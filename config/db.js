const mongoose = require('mongoose');

const connectDB = async () => {
  const { DB_USER, DB_PASSWORD, DB_HOST, DB_PORT, DB_NAME } = process.env;
  const mongoURI = `mongodb://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}?authSource=admin`;

  try {
    await mongoose.connect(mongoURI);
    console.log(`MongoDB успішно підключено: ${DB_HOST}:${DB_PORT}/${DB_NAME}`);
  } catch (error) {
    console.error('Помилка підключення до MongoDB:', error.message);
    process.exit(1);
  }
};

module.exports = connectDB;