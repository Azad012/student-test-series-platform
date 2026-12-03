require('dotenv').config();

module.exports = {
  PORT: Number(process.env.PORT || 4000),
  JWT_SECRET: process.env.JWT_SECRET || 'dev-test-series-secret-change-in-prod',
  JWT_EXPIRES_IN: '7d',
  MONGODB_URI: process.env.MONGODB_URI || '',
};
