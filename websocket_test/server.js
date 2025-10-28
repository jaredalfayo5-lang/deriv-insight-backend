// server.js
import { WebSocketServer } from 'ws';

const wss = new WebSocketServer({ port: 8000 });

wss.on('connection', (ws) => {
  console.log("✅ Client connected");
  ws.send(JSON.stringify({ message: "Hello from server!" }));

  ws.on('message', (message) => {
    console.log('📩 Received:', message.toString());
    ws.send(JSON.stringify({ message: "Server got your message!" }));
  });

  ws.on('close', () => console.log("❌ Client disconnected"));
});

console.log("🚀 WebSocket server running on ws://localhost:8000");
