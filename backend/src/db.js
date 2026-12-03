const mongoose = require('mongoose');
const config = require('./config');

async function connectDb(uri = config.MONGODB_URI) {
  if (!uri) {
    throw new Error('MONGODB_URI is not configured. Please set MONGODB_URI in environment variables.');
  }
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 25000,
  });
  return mongoose.connection;
}

async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDb,
  disconnectDb,
};
