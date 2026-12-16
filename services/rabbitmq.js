const amqp = require('amqplib');

let connection = null;
let channel = null;

const QUEUE_TO_BUSINESS = process.env.QUEUE_TO_BUSINESS || 'user_to_business_queue';
const QUEUE_FROM_BUSINESS = process.env.QUEUE_FROM_BUSINESS || 'business_to_user_queue';

const receivedMessages = [];

const connectRabbitMQ = async (retries = 5, delay = 5000) => {
  const rabbitUrl = process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672';

  for (let i = 1; i <= retries; i++) {
    try {
      connection = await amqp.connect(rabbitUrl);
      channel = await connection.createChannel();

      await channel.assertQueue(QUEUE_TO_BUSINESS, { durable: true });
      await channel.assertQueue(QUEUE_FROM_BUSINESS, { durable: true });

      console.log('RabbitMQ успішно підключено. Черги готові.');

      consumeFromBusiness();
      return;
    } catch (error) {
      console.error(`Спроба ${i}/${retries} підключення до RabbitMQ не вдалася:`, error.message);
      if (i === retries) {
        throw error;
      }
      await new Promise((res) => setTimeout(res, delay));
    }
  }
};

// Надсилання повідомлення до Бізнес-мікросервісу
const sendToBusinessService = async (payload) => {
  if (!channel) {
    throw new Error('Канал RabbitMQ не ініціалізовано');
  }

  const messageObject = {
    source: 'user-service',
    timestamp: new Date().toISOString(),
    data: payload,
  };

  const buffer = Buffer.from(JSON.stringify(messageObject));
  channel.sendToQueue(QUEUE_TO_BUSINESS, buffer, { persistent: true });
  console.log(`[RabbitMQ -> Бізнес] Надіслано у ${QUEUE_TO_BUSINESS}:`, messageObject);
  return messageObject;
};

// Зчитування повідомлень від Бізнес-мікросервісу
const consumeFromBusiness = () => {
  if (!channel) return;

  console.log(`Очікування повідомлень у черзі: ${QUEUE_FROM_BUSINESS}...`);

  channel.consume(QUEUE_FROM_BUSINESS, (msg) => {
    if (msg !== null) {
      const rawContent = msg.content.toString();
      let parsedContent;

      try {
        parsedContent = JSON.parse(rawContent);
      } catch {
        parsedContent = { text: rawContent };
      }

      console.log(`[RabbitMQ <- Бізнес] Отримано з ${QUEUE_FROM_BUSINESS}:`, parsedContent);

      receivedMessages.push({
        receivedAt: new Date().toISOString(),
        content: parsedContent,
      });

      channel.ack(msg);
    }
  });
};

const getReceivedMessages = () => receivedMessages;

module.exports = {
  connectRabbitMQ,
  sendToBusinessService,
  getReceivedMessages,
};