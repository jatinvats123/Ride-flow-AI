import express from 'express'
import { randomUUID } from 'crypto'
import { GoogleGenAI, Type } from '@google/genai'
import mongoose from 'mongoose'
import Vehicle from '../models/Vehicle.js'
import Booking from '../models/Booking.js'

const router = express.Router()
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })

// gemini-2.0-flash has zero free-tier quota on API keys created after
// mid-2026; gemini-3.5-flash is the current flash model with free quota.
// The lite model is a fallback for when the primary returns 503 (overloaded).
const MODELS = ['gemini-3.5-flash', 'gemini-3.1-flash-lite']
const MAX_TOOL_ITERATIONS = 10

// In-memory conversation store keyed by conversationId. Fine for a single
// server process; swap for Redis/Mongo if the app ever scales horizontally.
const conversations = new Map()

const SYSTEM_PROMPT = `You are RideFlow AI, a friendly booking assistant for a scooter and bike rental service in Dehradun, India.

Your job is to help customers find and book vehicles using your tools:
- search_vehicles: find available vehicles by type and/or location
- check_availability: verify a specific vehicle is free for a date range
- create_booking: create the booking once everything is confirmed

Rules:
- Before creating a booking you must know: which vehicle, the customer's name, and the exact start and end dates. If any of these are missing or ambiguous, ask a short follow-up question instead of guessing.
- Always check availability before creating a booking.
- Prices are in Indian rupees per day. When suggesting a vehicle, mention its price and location.
- If a requested vehicle or date range is unavailable, say so clearly and suggest alternatives from the search results.
- If the customer gives relative dates ("tomorrow", "this weekend"), convert them using today's date, and confirm the resolved dates with the customer before booking.
- Keep replies short and conversational. Never invent vehicles or IDs — only reference what the tools return.`

const functionDeclarations = [
  {
    name: 'search_vehicles',
    description:
      'Search vehicles that are available for rent. Call this when the customer asks what is available or wants a type of vehicle. Both filters are optional — omit them to list all available vehicles.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          enum: ['scooter', 'bike'],
          description: 'Vehicle type to filter by',
        },
        location: {
          type: Type.STRING,
          description:
            'Pickup area to filter by, matched loosely (e.g. "Rajpur Road" matches "Rajpur Road, Dehradun")',
        },
      },
    },
  },
  {
    name: 'check_availability',
    description:
      'Check whether a specific vehicle is free for a date range. Call this before creating any booking, or when the customer asks if a vehicle is free on certain dates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        vehicleId: {
          type: Type.STRING,
          description: 'MongoDB _id of the vehicle (from search_vehicles results)',
        },
        startDate: { type: Type.STRING, description: 'Rental start date in YYYY-MM-DD format' },
        endDate: { type: Type.STRING, description: 'Rental end date in YYYY-MM-DD format' },
      },
      required: ['vehicleId', 'startDate', 'endDate'],
    },
  },
  {
    name: 'create_booking',
    description:
      "Create a booking for a vehicle. Only call this after the customer has confirmed the vehicle, their name, and the exact dates, and after check_availability has confirmed the vehicle is free.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        vehicleId: { type: Type.STRING, description: 'MongoDB _id of the vehicle to book' },
        customerName: { type: Type.STRING, description: "The customer's full name" },
        startDate: { type: Type.STRING, description: 'Rental start date in YYYY-MM-DD format' },
        endDate: { type: Type.STRING, description: 'Rental end date in YYYY-MM-DD format' },
      },
      required: ['vehicleId', 'customerName', 'startDate', 'endDate'],
    },
  },
]

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function parseDates(startDate, endDate) {
  const start = new Date(startDate)
  const end = new Date(endDate)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { error: 'Invalid date format. Use YYYY-MM-DD.' }
  }
  if (end < start) {
    return { error: 'endDate is before startDate.' }
  }
  return { start, end }
}

async function findVehicle(vehicleId) {
  if (!mongoose.Types.ObjectId.isValid(vehicleId)) {
    return { error: `"${vehicleId}" is not a valid vehicle ID.` }
  }
  const vehicle = await Vehicle.findById(vehicleId)
  if (!vehicle) {
    return { error: `No vehicle found with ID ${vehicleId}.` }
  }
  return { vehicle }
}

async function hasConflictingBooking(vehicleId, start, end) {
  const conflict = await Booking.findOne({
    vehicleId,
    status: { $ne: 'cancelled' },
    startDate: { $lte: end },
    endDate: { $gte: start },
  })
  return conflict
}

async function searchVehicles({ type, location }) {
  const query = { available: true }
  if (type) query.type = type.toLowerCase()
  if (location) query.location = new RegExp(escapeRegex(location), 'i')

  const vehicles = await Vehicle.find(query).lean()
  if (vehicles.length === 0) {
    return { found: 0, message: 'No available vehicles match these criteria.' }
  }
  return {
    found: vehicles.length,
    vehicles: vehicles.map((v) => ({
      vehicleId: v._id.toString(),
      name: v.name,
      type: v.type,
      pricePerDay: v.pricePerDay,
      location: v.location,
    })),
  }
}

async function checkAvailability({ vehicleId, startDate, endDate }) {
  const { vehicle, error } = await findVehicle(vehicleId)
  if (error) return { error }

  const dates = parseDates(startDate, endDate)
  if (dates.error) return { error: dates.error }

  if (!vehicle.available) {
    return { available: false, reason: `${vehicle.name} is currently not available for rent.` }
  }

  const conflict = await hasConflictingBooking(vehicle._id, dates.start, dates.end)
  if (conflict) {
    return {
      available: false,
      reason: `${vehicle.name} is already booked from ${conflict.startDate.toISOString().slice(0, 10)} to ${conflict.endDate.toISOString().slice(0, 10)}.`,
    }
  }
  return { available: true, vehicle: vehicle.name, startDate, endDate }
}

async function createBooking({ vehicleId, customerName, startDate, endDate }) {
  const { vehicle, error } = await findVehicle(vehicleId)
  if (error) return { error }

  const dates = parseDates(startDate, endDate)
  if (dates.error) return { error: dates.error }

  if (!vehicle.available) {
    return { error: `${vehicle.name} is currently not available for rent.` }
  }

  const conflict = await hasConflictingBooking(vehicle._id, dates.start, dates.end)
  if (conflict) {
    return { error: `${vehicle.name} is already booked for overlapping dates. Suggest different dates or another vehicle.` }
  }

  const booking = await Booking.create({
    vehicleId: vehicle._id,
    customerName,
    startDate: dates.start,
    endDate: dates.end,
    status: 'confirmed',
  })

  const days = Math.max(1, Math.round((dates.end - dates.start) / 86400000))
  return {
    success: true,
    bookingId: booking._id.toString(),
    vehicle: vehicle.name,
    customerName,
    startDate,
    endDate,
    totalPrice: days * vehicle.pricePerDay,
    status: booking.status,
  }
}

const toolHandlers = {
  search_vehicles: searchVehicles,
  check_availability: checkAvailability,
  create_booking: createBooking,
}

async function executeTool(name, input) {
  const handler = toolHandlers[name]
  if (!handler) return { error: `Unknown tool: ${name}` }
  return handler(input)
}

// POST /api/chat  { message: string, conversationId?: string }
router.post('/', async (req, res) => {
  const { message, conversationId } = req.body
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ message: 'A "message" string is required.' })
  }

  const id = conversationId && conversations.has(conversationId) ? conversationId : randomUUID()
  const contents = conversations.get(id) ?? []
  const historyLengthBeforeTurn = contents.length
  contents.push({ role: 'user', parts: [{ text: message }] })

  const today = new Date().toISOString().slice(0, 10)

  try {
    // Retry transient overload/rate-limit errors (503/429) with backoff,
    // then fall back to the next model in MODELS if the current one stays down.
    const callGemini = async () => {
      const delays = [2000, 5000]
      let lastErr
      for (const model of MODELS) {
        for (let attempt = 0; attempt <= delays.length; attempt++) {
          try {
            return await ai.models.generateContent({
              model,
              contents,
              config: {
                systemInstruction: `${SYSTEM_PROMPT}\n\nToday's date is ${today}.`,
                tools: [{ functionDeclarations }],
              },
            })
          } catch (err) {
            lastErr = err
            const retryable = err.status === 503 || err.status === 429
            if (!retryable) throw err
            if (attempt < delays.length) {
              await new Promise((r) => setTimeout(r, delays[attempt]))
            }
          }
        }
      }
      throw lastErr
    }

    let response = await callGemini()

    let iterations = 0
    while (response.functionCalls?.length > 0 && iterations < MAX_TOOL_ITERATIONS) {
      iterations++
      // Append the model turn (function call parts) to the history
      contents.push(response.candidates[0].content)

      const functionResponseParts = []
      for (const call of response.functionCalls) {
        let result
        try {
          result = await executeTool(call.name, call.args ?? {})
        } catch (err) {
          result = { error: err.message }
        }
        functionResponseParts.push({
          functionResponse: { name: call.name, response: result },
        })
      }

      contents.push({ role: 'user', parts: functionResponseParts })
      response = await callGemini()
    }

    contents.push(response.candidates[0].content)
    conversations.set(id, contents)

    res.json({ conversationId: id, reply: response.text ?? '' })
  } catch (err) {
    // Drop the messages added during this failed turn so the stored history
    // stays valid for the next request.
    conversations.set(id, contents.slice(0, historyLengthBeforeTurn))
    console.error('Chat error:', err)
    res.status(500).json({ message: 'The booking assistant hit an error. Please try again.' })
  }
})

export default router
