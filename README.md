# render-socketio-chat

Node.js（Express）+ Socket.io で作った、必要最低限のチャットアプリです。
Render の Web Service としてそのままデプロイできます。

## 機能

- 表示名（10文字まで）を決めて入室します。表示名はブラウザに保存され、次回以降も入力欄に入ります。
- 部屋名の入力欄が空欄ならフリールームに入ります。部屋名を入力すると、同じ部屋名の人どうしだけで話せます。
- 入退室の通知と在室人数の表示があります。
- 入室すると、その部屋の直近 50 件までの履歴が表示されます。
- メッセージに既読人数（「既読1」など）が付き、押すと既読した人の一覧が出ます。名前を変えた人は「前の名前 → 現在の名前」と表示されます。
- 名前はヘッダーの入力欄から変更できます。変更後の名前もブラウザに保存されます。

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `server.js` | Express + Socket.io サーバー |
| `public/index.html` | 画面（CSS・JS 込み） |
| `package.json` | 依存関係と `npm start` |
| `render.yaml` | Render Blueprint の設定 |

## ローカルで動かす

```bash
npm install
npm start
```

ブラウザで http://localhost:3000 を開き、別のタブやウィンドウでも同じ URL を開くとチャットできます。

## Render へのデプロイ

1. このフォルダを GitHub リポジトリに push する
2. Render ダッシュボードで **New → Web Service** を選び、リポジトリを接続する
3. 次のとおり設定する

   | 項目 | 値 |
   | --- | --- |
   | Runtime | Node |
   | Build Command | `npm install` |
   | Start Command | `npm start` |

4. **Create Web Service** を押す

`render.yaml` を置いてあるので、**New → Blueprint** でリポジトリを選ぶと上記設定を自動で読み込ませられます。`plan` は指定していないので、作成時にワークスペース側の既定プランを確認してください。

## 補足

- ポートは Render が渡す `PORT` 環境変数を使い、`0.0.0.0` で listen しています。
- Socket.io のクライアント JS はサーバーから配信しているので、CDN は不要です。
- 履歴と在室者情報はサーバーのメモリ上にだけ持ちます。再起動やデプロイのたびに消え、誰もいなくなった部屋の履歴も消えます。
- 既読はタブごとに別の利用者として数えます（識別子は `sessionStorage`）。同じタブで入り直して名前を変えた場合は「名前を変更した」とみなします。
- 無料インスタンスは、しばらくアクセスがないとスリープします。
- インスタンスを複数に増やす場合は、Socket.io の Redis アダプター（`@socket.io/redis-adapter`）が必要です。1 インスタンスなら不要です。
- 部屋名は 20 文字、メッセージは 500 文字までです。変更する場合は `server.js` 冒頭の定数と `public/index.html` の `maxlength` を書き換えてください。
