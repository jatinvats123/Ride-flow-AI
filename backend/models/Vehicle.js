import mongoose from 'mongoose'

const vehicleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    type: { type: String, required: true },
    pricePerDay: { type: Number, required: true },
    available: { type: Boolean, default: true },
    location: { type: String, required: true },
  },
  { timestamps: true }
)

export default mongoose.model('Vehicle', vehicleSchema)
