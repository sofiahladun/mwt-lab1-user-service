const jwt = require('jsonwebtoken');
const User = require('../models/User');

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Відсутній або некоректний токен авторизації' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);
    const user = await User.findById(decoded.userId).select('-password');

    if (!user || user.isDeleted) {
      return res.status(401).json({ message: 'Обліковий запис оператора видалено або не знайдено' });
    }
    if (user.isBlocked) {
      return res.status(403).json({ message: 'Обліковий запис оператора заблоковано' });
    }

    req.user = { userId: user._id.toString(), username: user.username, role: user.role };
    next();
  } catch (error) {
    return res.status(403).json({ message: 'Недійсний або прострочений JWT-токен' });
  }
};

module.exports = authMiddleware;