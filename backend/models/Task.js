const mongoose = require('mongoose');
const { Schema } = mongoose;

const taskSchema = new Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  creatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  assignee: { type: String, required: true }, // store assignee email for easy lookup
  status: { type: String, enum: ['todo', 'in-progress', 'done'], default: 'todo' },
  completed: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('Task', taskSchema);
