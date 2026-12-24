import { Server, Socket } from 'socket.io';
import { ExpertService } from './expert.service.js';
import { prisma } from '../../db/client.js';
import { logger } from '../../config/logger.js';
import { socketAuthMiddleware } from '../../common/middleware/socketAuth.js';

const expertService = new ExpertService();

async function isSessionParticipant(sessionId: string, userId: string): Promise<boolean> {
  if (!sessionId || !userId) return false;
  const session = await prisma.expertChatSession.findUnique({
    where: { id: sessionId },
    select: { userId: true, expertId: true },
  });
  return Boolean(session && (session.userId === userId || session.expertId === userId));
}

export function setupExpertSocket(io: Server) {
  // Expert chat uses the root namespace (clients connect to root)
  io.use(socketAuthMiddleware);

  io.on('connection', (socket: Socket) => {
    const userId = (socket as any).userId;
    logger.info({ userId, socketId: socket.id }, 'User connected to Expert Chat Socket');

    socket.on('join_session', async ({ sessionId }) => {
      try {
        if (!(await isSessionParticipant(sessionId, userId))) {
          socket.emit('error', { message: 'Unauthorized access to chat session' });
          return;
        }
        socket.join(sessionId);
        logger.info({ userId, sessionId }, 'User joined expert chat room');
      } catch (error) {
        logger.error({ error, sessionId, userId }, 'Failed to join expert chat room');
        socket.emit('error', { message: 'Failed to join session' });
      }
    });

    socket.on('send_message', async ({ sessionId, content }) => {
      logger.info({ userId, sessionId }, 'Socket send_message received');
      try {
        if (!(await isSessionParticipant(sessionId, userId))) {
          socket.emit('error', { message: 'Unauthorized access to chat session' });
          return;
        }
        const message = await expertService.saveMessage(sessionId, userId, content);
        io.to(sessionId).emit('new_message', message);
      } catch (error) {
        logger.error({ error, sessionId, userId }, 'Failed to process socket message');
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    socket.on('typing', async ({ sessionId, isTyping }) => {
      try {
        if (!(await isSessionParticipant(sessionId, userId))) return;
        socket.to(sessionId).emit('user_typing', { userId, isTyping });
      } catch {
        // ignore typing lookup errors
      }
    });

    socket.on('disconnect', () => {
      logger.info({ userId }, 'User disconnected from Expert Chat Socket');
    });
  });
}
