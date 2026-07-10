import express from 'express'
import Vehicle from '../models/Vehicle.js'

const router = express.Router()

// GET /api/vehicles
router.get('/', async (req, res) => {
  try {
    const vehicles = await Vehicle.find()
    res.json(vehicles)
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
})

// GET /api/vehicles/:id
router.get('/:id', async (req, res) => {
  try {
    const vehicle = await Vehicle.findById(req.params.id)
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' })
    res.json(vehicle)
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
})

// POST /api/vehicles
router.post('/', async (req, res) => {
  try {
    const vehicle = await Vehicle.create(req.body)
    res.status(201).json(vehicle)
  } catch (err) {
    res.status(400).json({ message: err.message })
  }
})

// PUT /api/vehicles/:id
router.put('/:id', async (req, res) => {
  try {
    const vehicle = await Vehicle.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    })
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' })
    res.json(vehicle)
  } catch (err) {
    res.status(400).json({ message: err.message })
  }
})

// DELETE /api/vehicles/:id
router.delete('/:id', async (req, res) => {
  try {
    const vehicle = await Vehicle.findByIdAndDelete(req.params.id)
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' })
    res.json({ message: 'Vehicle deleted' })
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
})

export default router
