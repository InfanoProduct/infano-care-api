import type { Socket } from "socket.io";
import { verifyActiveAccount } from "./requireAuth.js";

export async function socketAuthMiddleware(socket: Socket, next: (err?: Error) => void) {
  const auth = socket.handshake.headers.authorization;
  const token = socket.handshake.auth.token ?? (auth?.startsWith("Bearer ") ? auth.slice(7) : undefined);
  if (typeof token !== "string" || token.length>4096) return next(new Error("Authentication required."));
  try {
    const identity = await verifyActiveAccount(token);
    Object.assign(socket,{userId:identity.user.id});
    socket.data.role = identity.user.role;
    // Reconnect with a fresh token after expiry. Account revocation is also polled.
    const timer = setInterval(async()=>{
      try { await verifyActiveAccount(token); } catch { socket.disconnect(true); }
    },30000);
    timer.unref();
    const expiry = setTimeout(()=>socket.disconnect(true),Math.max(0,identity.expiresAt-Date.now()));
    expiry.unref();
    socket.on("disconnect",()=>{clearTimeout(expiry);clearInterval(timer);});
    next();
  } catch { next(new Error("Authentication required.")); }
}
