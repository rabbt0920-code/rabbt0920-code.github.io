(function (global) {
  'use strict';

  class RoomClient {
    constructor() {
      this.socket = null;
      this.listeners = new Set();
      this.connected = false;
    }

    connect() {
      if (this.connected && this.socket?.readyState === WebSocket.OPEN) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const protocol = global.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(`${protocol}//${global.location.host}/ws`);
        this.socket = socket;
        const timeout = global.setTimeout(() => {
          if (socket.readyState !== WebSocket.OPEN) {
            socket.close();
            reject(new Error('連線逾時，請確認房間伺服器已啟動。'));
          }
        }, 8000);
        socket.addEventListener('open', () => {
          global.clearTimeout(timeout);
          this.connected = true;
          resolve();
        }, { once: true });
        socket.addEventListener('error', () => {
          global.clearTimeout(timeout);
          reject(new Error('無法連線到房間伺服器。請使用 npm run serve 啟動 v0.5.0 伺服器。'));
        });
        socket.addEventListener('close', () => {
          this.connected = false;
          this.#emit({ type: 'connection:closed' });
        });
        socket.addEventListener('message', event => {
          try { this.#emit(JSON.parse(event.data)); }
          catch (_) { this.#emit({ type: 'error', message: '伺服器回傳了無法辨識的資料。' }); }
        });
      });
    }

    send(message) {
      if (!this.connected || !this.socket || this.socket.readyState !== WebSocket.OPEN) {
        throw new Error('目前尚未連線到房間伺服器。');
      }
      this.socket.send(JSON.stringify(message));
    }

    onMessage(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    close() {
      if (this.socket && this.socket.readyState <= WebSocket.OPEN) this.socket.close(1000, 'client closed');
      this.connected = false;
    }

    #emit(message) {
      this.listeners.forEach(listener => {
        try { listener(message); } catch (error) { console.error(error); }
      });
    }
  }

  global.TRPGRoomClient = RoomClient;
})(window);
