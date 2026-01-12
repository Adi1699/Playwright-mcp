import { io, Socket } from "socket.io-client";

type SocketClient = {
  socket: Socket;
  sendExecutionMessage: (app_id: string, message: string) => void;
  sendTestCaseExecutionMessage: (app_id: string, message: string) => void;
  sendliveFrames: (app_id: string, message: string) => void;
};

export function createSocketClient(serverUrl: string): SocketClient {
  const socket: Socket = io(serverUrl, {
    transports: ["websocket"],
    reconnectionAttempts: 5,
    timeout: 10000
  });

  // Event listeners
  socket.on("connect", () => {
    console.warn("Connected to server with ID:", socket.id);
  });

  socket.on("message", (data) => {
    console.warn("Message from server:", data);
  });

  socket.on("disconnect", () => {
    console.warn("Disconnected from server");
  });

  function sendExecutionMessage(app_id: string, message: string): void {
    socket.emit("execution", { app_id, message });
  }
  
  function sendTestCaseExecutionMessage(app_id: string, message: string): void {
    socket.emit("testcase", { app_id, message });
  }

  function sendliveFrames(app_id: string, message: string): void {
    socket.emit("browser", { app_id, message });
  }

  return {
    socket,
    sendExecutionMessage,
    sendTestCaseExecutionMessage,
    sendliveFrames
  };
}