const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { sendToBusinessService, getReceivedMessages } = require('../services/rabbitmq');

const router = express.Router();

// 1. Створення/реєстрація оператора (role: "operator" або "admin")
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, role } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ message: 'Заповніть username, email та password' });
    }

    const existing = await User.findOne({ $or: [{ username }, { email }] });
    if (existing) {
      return res.status(409).json({ message: 'Оператор із таким логіном або email вже існує' });
    }

    const user = await User.create({
      username,
      email,
      password,
      role: role === 'admin' ? 'admin' : 'operator',
    });

    await sendToBusinessService({
      event: 'OPERATOR_REGISTERED',
      operatorId: user._id,
      username: user.username,
      role: user.role,
    });

    res.status(201).json({
      message: 'Оператора успішно створено',
      user: { id: user._id, username: user.username, email: user.email, role: user.role },
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка реєстрації', error: error.message });
  }
});

// 2. Вхід оператора у кабінет (видача JWT)
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: 'Введіть логін та пароль' });
    }

    const user = await User.findOne({ username });
    if (!user || user.isDeleted) {
      return res.status(401).json({ message: 'Невірний логін або акаунт видалено' });
    }
    if (user.isBlocked) {
      return res.status(403).json({ message: 'Користувача оператора заблоковано' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Невірний логін або пароль' });
    }

    const token = jwt.sign(
      { userId: user._id, username: user.username, role: user.role },
      process.env.JWT_SECRET_KEY,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    res.status(200).json({
      message: 'Вхід успішний',
      token,
      user: { id: user._id, username: user.username, role: user.role, isBlocked: user.isBlocked },
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка авторизації', error: error.message });
  }
});

// 3. Кабінет поточного оператора
router.get('/me', authMiddleware, async (req, res) => {
  const user = await User.findById(req.user.userId).select('-password');
  res.status(200).json({ user });
});

// 4. Блокування / розблокування користувача оператора
router.patch('/operators/:id/block', authMiddleware, async (req, res) => {
  try {
    const isBlocked = req.body.isBlocked !== undefined ? Boolean(req.body.isBlocked) : true;
    const operator = await User.findOneAndUpdate(
      { _id: req.params.id, isDeleted: false },
      { isBlocked },
      { new: true }
    ).select('-password');

    if (!operator) {
      return res.status(404).json({ message: 'Оператора не знайдено' });
    }

    await sendToBusinessService({
      event: isBlocked ? 'OPERATOR_BLOCKED' : 'OPERATOR_UNBLOCKED',
      operatorId: operator._id,
      username: operator.username,
    });

    res.status(200).json({
      message: isBlocked ? 'Оператора заблоковано' : 'Оператора розблоковано',
      operator,
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка блокування', error: error.message });
  }
});

// 5. Видалення даних про оператора (SOFT DELETE)
router.delete('/operators/:id', authMiddleware, async (req, res) => {
  try {
    const operator = await User.findOneAndUpdate(
      { _id: req.params.id, isDeleted: false },
      { isDeleted: true, deletedAt: new Date(), isBlocked: true },
      { new: true }
    ).select('-password');

    if (!operator) {
      return res.status(404).json({ message: 'Оператора не знайдено або вже видалено' });
    }

    await sendToBusinessService({
      event: 'OPERATOR_DELETED',
      operatorId: operator._id,
      username: operator.username,
    });

    res.status(200).json({
      message: 'Дані оператора видалено (soft delete)',
      operator,
    });
  } catch (error) {
    res.status(500).json({ message: 'Помилка видалення', error: error.message });
  }
});

// 6. Надсилання повідомлення в RabbitMQ для Бізнес-сервісу
router.post('/send-message', authMiddleware, async (req, res) => {
  try {
    const { event, payload } = req.body;
    if (!event) return res.status(400).json({ message: 'Поле event обовʼязкове' });

    const sent = await sendToBusinessService({
      event,
      senderUserId: req.user.userId,
      senderUsername: req.user.username,
      senderRole: req.user.role,
      payload: payload || {},
    });

    res.status(200).json({ message: 'Повідомлення надіслано до RabbitMQ', details: sent });
  } catch (error) {
    res.status(500).json({ message: 'Помилка відправки в RabbitMQ', error: error.message });
  }
});

// 7. Перегляд повідомлень від Бізнес-сервісу
router.get('/messages', authMiddleware, (req, res) => {
  res.status(200).json({ count: getReceivedMessages().length, messages: getReceivedMessages() });
});

module.exports = router;