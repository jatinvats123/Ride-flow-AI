import 'dotenv/config'
import mongoose from 'mongoose'
import connectDB from '../config/db.js'
import Vehicle from '../models/Vehicle.js'

const vehicles = [
  {
    name: 'Honda Activa 6G',
    type: 'scooter',
    pricePerDay: 400,
    available: true,
    location: 'Rajpur Road, Dehradun',
  },
  {
    name: 'TVS Jupiter',
    type: 'scooter',
    pricePerDay: 380,
    available: true,
    location: 'Clock Tower, Dehradun',
  },
  {
    name: 'Royal Enfield Classic 350',
    type: 'bike',
    pricePerDay: 900,
    available: true,
    location: 'Sahastradhara Road, Dehradun',
  },
  {
    name: 'Bajaj Pulsar 150',
    type: 'bike',
    pricePerDay: 650,
    available: true,
    location: 'ISBT, Dehradun',
  },
  {
    name: 'Ather 450X',
    type: 'scooter',
    pricePerDay: 500,
    available: false,
    location: 'Prem Nagar, Dehradun',
  },
]

const seedVehicles = async () => {
  await connectDB()

  try {
    await Vehicle.deleteMany()
    await Vehicle.insertMany(vehicles)
    console.log('Vehicles seeded successfully')
  } catch (err) {
    console.error('Seeding error:', err.message)
  } finally {
    await mongoose.disconnect()
  }
}

seedVehicles()
