import { canJoinRoom } from "../../common/middleware/socket-rooms.js";
import { Server, Socket, Namespace } from 'socket.io';
import { logger } from '../../config/logger.js';
import { socketAuthMiddleware } from '../../common/middleware/socketAuth.js';
import { FriendsChatService } from './friends.chat.service.js';

let friendsNsp: Namespace | null = null;
let chatService: FriendsChatService;

function getChatService() {
  if (!chatService) {
    chatService = new FriendsChatService();
  }
  return chatService;
}

export function setupFriendsSocket(io: Server) {
  friendsNsp = io.of('/friends');
  
  friendsNsp.use(socketAuthMiddleware);

  friendsNsp.on('connection', (socket: Socket) => {
    const userId = (socket as any).userId;
    logger.info({ userId, socketId: socket.id }, 'User connected to Friends Socket');

    socket.join(`user:${userId}`);

    socket.on('subscribe_chat', async (matchId: string) => {
      if (!(await canJoinRoom('friend',matchId,userId))) return;
      socket.join(`match_${matchId}`);
      logger.info({ userId, matchId }, 'Joined friend chat room');
    });

    socket.on('read_messages', async (data: { matchId: string }) => {
      try {
        const uid = (socket as any).userId;
        if (!(await canJoinRoom("friend",data?.matchId,uid))) return;
        await getChatService().markAsRead(uid, data.matchId);
        friendsNsp?.to(`match_${data.matchId}`).emit('messages_read', {
          type: 'messages_read',
          matchId: data.matchId,
          readerId: uid,
        });
      } catch (error) {
        logger.error( 'Failed to mark friend messages as read via socket');
      }
    });

    socket.on('unsubscribe_chat', (matchId: string) => {
      socket.leave(`match_${matchId}`);
    });

    socket.on('send_message', async (data: { matchId: string; content?: string; mediaUrl?: string; messageType?: string; clientId?: string }) => {
      try {
        const uid = (socket as any).userId;
        if (!(await canJoinRoom("friend",data?.matchId,uid))) return;
        const messageContent = data.content || data.mediaUrl || '';
        const result = await getChatService().createMessage(uid, data.matchId, messageContent);

        // Broadcast message to both users in the match room
        const { matchId: _mId, ...msgRest } = result.message;
        friendsNsp?.to(`match_${data.matchId}`).emit('message', {
          type: 'message',
          matchId: data.matchId,
          clientId: data.clientId,
          mediaUrl: data.mediaUrl,
          messageType: data.messageType || (data.mediaUrl ? 'VOICE' : 'TEXT'),
          ...msgRest
        });

        // Handle GPD safety signals
        if (result.gpdStatus === 'WARNING') {
          socket.emit('grooming_check', { 
            text: "Friendly reminder: We recommend keeping all chats within the app for your safety. 💜" 
          });
        } else if (result.gpdStatus === 'SUSPENDED') {
          friendsNsp?.to(`match_${data.matchId}`).emit('safety_alert', {
            severity: 'suspended',
            message: 'This chat has been temporarily suspended for a safety review. Please stay safe!'
          });
        }
      } catch (error: any) {
        if (error.statusCode === 422 || error.statusCode === 403) {
          socket.emit('safety_alert', { severity: 'warning', message: error.message });
        } else {
          logger.error( 'Failed to process friend message');
          socket.emit('error', { message: 'Failed to send message' });
        }
      }
    });

    socket.on('edit_message', async (data: { matchId: string; messageId: string; content: string }) => {
      try {
        const uid = (socket as any).userId;
        if (!(await canJoinRoom("friend",data?.matchId,uid))) return;
        const result = await getChatService().editMessage(uid, data.matchId, data.messageId, data.content);

        const { matchId: _mId, ...msgRest } = result.message;
        friendsNsp?.to(`match_${data.matchId}`).emit('message_edited', {
          matchId: data.matchId,
          ...msgRest
        });

        if (result.gpdStatus === 'WARNING') {
          socket.emit('grooming_check', { 
            text: "Friendly reminder: We recommend keeping all chats within the app for your safety. 💜" 
          });
        } else if (result.gpdStatus === 'SUSPENDED') {
          friendsNsp?.to(`match_${data.matchId}`).emit('safety_alert', {
            severity: 'suspended',
            message: 'This chat has been temporarily suspended for a safety review. Please stay safe!'
          });
        }
      } catch (error: any) {
        if (error.statusCode === 422 || error.statusCode === 403) {
          socket.emit('safety_alert', { severity: 'warning', message: error.message });
        } else {
          logger.error( 'Failed to edit message');
          socket.emit('error', { message: 'Failed to edit message' });
        }
      }
    });

    socket.on('unsend_message', async (data: { matchId: string; messageId: string }) => {
      try {
        const uid = (socket as any).userId;
        if (!(await canJoinRoom("friend",data?.matchId,uid))) return;
        await getChatService().unsendMessage(uid, data.matchId, data.messageId);

        friendsNsp?.to(`match_${data.matchId}`).emit('message_unsent', {
          matchId: data.matchId,
          messageId: data.messageId
        });
      } catch (error: any) {
        logger.error( 'Failed to unsend message');
        socket.emit('error', { message: 'Failed to unsend message' });
      }
    });

    socket.on('typing_indicator', async (data: { matchId: string; isTyping: boolean }) => {
      if (!(await canJoinRoom('friend',data?.matchId,userId))) return;
      socket.to(`match_${data.matchId}`).emit('peer_typing', { 
        matchId: data.matchId, 
        isTyping: data.isTyping 
      });
    });

    socket.on('disconnect', () => {
      logger.info({ userId }, 'User disconnected from Friends Socket');
    });
  });
}

export function emitFriendMatch(userId: string, payload: any) {
  if (!friendsNsp) {
    logger.warn('Friends Socket not initialized. Cannot emit friend_match event.');
    return;
  }
  friendsNsp.to(`user:${userId}`).emit('friend_match', payload);
}
