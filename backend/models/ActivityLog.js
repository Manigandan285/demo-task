const mongoose = require('mongoose');
const { Schema } = mongoose;

const activitySchema = new Schema({
  taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
  action: { type: String, required: true }, // created, updated, deleted
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  detail: { type: Schema.Types.Mixed }, // arbitrary change detail
}, { timestamps: true });

module.exports = mongoose.model('ActivityLog', activitySchema);
