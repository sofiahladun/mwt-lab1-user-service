const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { sendToBusinessService, getReceivedMessages } = require('../services/rabbitmq');

const router = express.Router();

// Реєстрація користувача
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, role } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ message: 'Заповніть поля username, email та password' });
    }

    const existingUser = await User.findOne({ $or: [{ username }, { email }] });
    if (existingUser) {
      return res.status(409).json({ message: 'Користувач із таким логіном або email вже існує' });
    }

    const user = await User.create({ username, email, password, role });

    // Автоматично сповіщаємо Бізнес-мікросервіс про нового користувача
    await sendToBusinessService({
      event: 'USER_REGISTERED',
      userId: user._id,
      username: user.username,
      email: user.email,
    });

    res.status(201).json({
      message: 'Користувача успішно зареєстровано',
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка сервера при реєстрації', error: error.message });
  }
});

// Авторизація за логіном і паролем + видача JWT-токена
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ message: 'Введіть логін (username) та пароль (password)' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).json({ message: 'Невірний логін або пароль' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Невірний логін або пароль' });
    }

    const payload = {
      userId: user._id,
      username: user.username,
      role: user.role,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET_KEY, {
      expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    });

    res.status(200).json({
      message: 'Авторизація успішна',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка сервера при авторизації', error: error.message });
  }
});

// Перевірка профілю за JWT-токеном
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'Користувача не знайдено' });
    }
    res.status(200).json({ user });
  } catch (error) {
    res.status(500).json({ message: 'Помилка отримання профілю', error: error.message });
  }
});

// Надсилання довільного повідомлення до Бізнес-мікросервісу через RabbitMQ
router.post('/send-message', authMiddleware, async (req, res) => {
  try {
    const { event, payload } = req.body;

    if (!event) {
      return res.status(400).json({ message: 'Поле event є обовʼязковим' });
    }

    const sent = await sendToBusinessService({
      event,
      senderUserId: req.user.userId,
      senderUsername: req.user.username,
      payload: payload || {},
    });

    res.status(200).json({
      message: 'Повідомлення успішно надіслано до RabbitMQ',
      details: sent,
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка відправки в RabbitMQ', error: error.message });
  }
});

// Перегляд усіх повідомлень, отриманих від Бізнес-мікросервісу
router.get('/messages', authMiddleware, (req, res) => {
  res.status(200).json({
    count: getReceivedMessages().length,
    messages: getReceivedMessages(),
  });
});

module.exports = router;