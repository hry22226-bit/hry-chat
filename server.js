'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
// origin が null になる sandbox 化された iframe からも polling で接続できるよう CORS を許可する
// （WebSocket は CORS の対象外なので、元々どの origin からも接続できる）
const io = new Server(server, { cors: { origin: '*' } });

// Render は待ち受けポートを PORT 環境変数で渡してくる
const PORT = process.env.PORT || 3000;

// Render のリバースプロキシ経由でも client IP を正しく取得できるようにする
app.set('trust proxy', 1);

app.use(express.static(path.join(__dirname, 'public')));

// トップページは public/index.html。無ければリポジトリ直下の index.html を使う
const INDEX = ['public/index.html', 'index.html']
  .map((file) => path.join(__dirname, file))
  .find((file) => fs.existsSync(file));

app.get('/', (_req, res) => {
  if (INDEX) res.sendFile(INDEX);
  else res.sendStatus(404);
});

// ヘルスチェック用
app.get('/healthz', (_req, res) => res.send('ok'));

const NAME_MAX = 10; // 表示名は10文字まで
const ROOM_MAX = 20; // 部屋名は20文字まで
const MESSAGE_MAX = 500;
const HISTORY_LIMIT = 50;
const FREE_ROOM = 'free'; // フリールームの内部名（指定された部屋は "name:部屋名" で区別する）

// 部屋ごとの状態（メモリ上のみ。再起動すると消える）
//   members: 入室中の socket.id
//   users:   userId -> { name, previousName }（退室後も既読名单に出すため残す）
//   history: 直近のメッセージ
const rooms = new Map();
let nextMessageId = 1;

function getRoom(room) {
  let state = rooms.get(room);
  if (!state) {
    state = { members: new Set(), users: new Map(), history: [] };
    rooms.set(room, state);
  }
  return state;
}

// 既読した人の一覧。名前を変えた人は「前の名前 → 現在の名前」と表示できるよう両方返す
function readersOf(state, message) {
  return [...message.readBy].map((userId) => state.users.get(userId)).filter(Boolean);
}

// クライアントへ送る形のメッセージ
function toClient(state, message) {
  return {
    id: message.id,
    name: message.name,
    text: message.text,
    time: message.time,
    readers: readersOf(state, message),
  };
}

// 表示名を更新する。変わったら true を返し、既読名单の表記も更新して通知する
function setName(room, state, userId, name) {
  const user = state.users.get(userId);
  if (!user) {
    state.users.set(userId, { name, previousName: null });
    return false;
  }
  if (user.name === name) return false;

  user.previousName = user.name;
  user.name = name;

  for (const message of state.history) {
    if (message.readBy.has(userId)) {
      io.to(room).emit('read', { id: message.id, readers: readersOf(state, message) });
    }
  }
  return true;
}

io.on('connection', (socket) => {
  // 入室（room が空文字ならフリールーム）
  socket.on('join', (payload) => {
    if (socket.data.room) return; // 二重入室は無視

    const name = String(payload?.name ?? '').trim().slice(0, NAME_MAX) || '名無し';
    const userId = String(payload?.userId ?? '').slice(0, 50) || socket.id;
    const roomName = String(payload?.room ?? '').trim().slice(0, ROOM_MAX);
    const room = roomName ? `name:${roomName}` : FREE_ROOM;
    const state = getRoom(room);

    socket.data.userId = userId;
    socket.data.room = room;
    state.members.add(socket.id);
    socket.join(room);

    // 同じ人が別の名前で入り直した場合も「名前を変更した」とみなす
    setName(room, state, userId, name);

    socket.emit('history', state.history.map((message) => toClient(state, message)));
    socket.to(room).emit('system', `${name} さんが入室しました`);
    io.to(room).emit('users', state.members.size);
  });

  // 名前変更
  socket.on('rename', (name) => {
    const { room, userId } = socket.data;
    const state = rooms.get(room);
    if (!state) return;

    const previousName = state.users.get(userId).name;
    const newName = String(name ?? '').trim().slice(0, NAME_MAX) || '名無し';
    if (!setName(room, state, userId, newName)) return;

    io.to(room).emit('system', `${previousName} さんが ${newName} さんに名前を変更しました`);
  });

  // 既読
  socket.on('read', (id) => {
    const { room, userId } = socket.data;
    const state = rooms.get(room);
    if (!state) return;

    const message = state.history.find((m) => m.id === id);
    // 自分のメッセージは既読にしない。既に既読なら何もしない
    if (!message || message.userId === userId || message.readBy.has(userId)) return;

    message.readBy.add(userId);
    io.to(room).emit('read', { id: message.id, readers: readersOf(state, message) });
  });

  // メッセージ送信
  socket.on('chat', (text) => {
    const { room, userId } = socket.data;
    const state = rooms.get(room);
    if (!state) return; // 入室前の送信は無視

    const body = String(text ?? '').trim().slice(0, MESSAGE_MAX);
    if (!body) return;

    const message = {
      id: nextMessageId++,
      userId,
      name: state.users.get(userId).name,
      text: body,
      time: Date.now(),
      readBy: new Set(),
    };
    state.history.push(message);
    if (state.history.length > HISTORY_LIMIT) state.history.shift();

    io.to(room).emit('chat', toClient(state, message));
  });

  // 退室
  socket.on('disconnect', () => {
    const { room, userId } = socket.data;
    const state = rooms.get(room);
    if (!state) return;

    const name = state.users.get(userId).name;
    state.members.delete(socket.id);
    if (state.members.size === 0) {
      rooms.delete(room); // 誰もいなくなった部屋の履歴は消す
      return;
    }

    socket.to(room).emit('system', `${name} さんが退室しました`);
    io.to(room).emit('users', state.members.size);
  });
});

// Render では 0.0.0.0 で listen しないと外部からアクセスできない
server.listen(PORT, '0.0.0.0', () => {
  console.log(`listening on port ${PORT}`);
});