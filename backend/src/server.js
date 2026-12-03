const config = require('./config');
const { connectDb } = require('./db');
const { createApp } = require('./app');
const { ensureSeedData } = require('./seed');

async function start() {
  await connectDb();
  console.log('Connected to MongoDB');
  await ensureSeedData();

  const app = createApp();
  app.listen(config.PORT, () => {
    console.log(`Test Series API listening on http://localhost:${config.PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
