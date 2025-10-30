// server/index.js
// Quantum Messenger Server (CORS-ready)

const express = require('express');
const cors = require('cors');
// bodyParser מיותר החל מ-Express 4.16+, משתמשים ב-express.json/urlencoded
const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

// ---------- Config ----------
const app = express();
const PORT = process.env.PORT || 3001;
const DATA_DIR = path.join(__dirname, 'data');

// ----- CORS: מקורות מותרים -----
const DEFAULT_ORIGINS = [
  'https://quantum-messenger-s778ns73e-avis-projects-3543b9e3.vercel.app', // הפרונט שלך ב-Vercel
  'http://localhost:3000',
  'http://localhost:5173',
];
const envOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
const ALLOWED_ORIGINS = envOrigins.length ? envOrigins : DEFAULT_ORIGINS;

const corsOpts = {
  origin(origin, cb) {
    // לאפשר לכלים ללא Origin (curl/Postman) וגם בריאות שרת
    if (!origin) return cb(null, true);
    return ALLOWED_ORIGINS.includes(origin)
      ? cb(null, true)
      : cb(new Error(`Not allowed by CORS: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false, // שנה ל-true רק אם אתה באמת משתמש ב-cookies/credentials בצד לקוח
};

// ---------- Middleware ----------
app.use(cors(corsOpts));
app.options('*', cors(corsOpts)); // מענה מלא ל-preflight
app.use((req, res, next) => {
  // למנוע קאשינג שגוי כשה-Origin משתנה
  res.header('Vary', 'Origin');
  next();
});

// פרסרים
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// סטטי (אם יש)
app.use(express.static('public'));

// ---------- Data init ----------
async function initDataDir() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.mkdir(path.join(DATA_DIR, 'users'), { recursive: true });
    await fs.mkdir(path.join(DATA_DIR, 'chats'), { recursive: true });
    await fs.mkdir(path.join(DATA_DIR, 'groups'), { recursive: true });
  } catch (error) {
    console.error('Error creating data directory:', error);
  }
}

// ---------- Utils ----------
function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// ---------- Users ----------
app.get('/api/users/check/:username', async (req, res) => {
  try {
    const userPath = path.join(DATA_DIR, 'users', `${req.params.username}.json`);
    try {
      await fs.access(userPath);
      res.json({ exists: true });
    } catch {
      res.json({ exists: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/register', async (req, res) => {
  try {
    const { username, name, password } = req.body;
    if (!username || !name || !password) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const userPath = path.join(DATA_DIR, 'users', `${username}.json`);
    try {
      await fs.access(userPath);
      return res.status(400).json({ error: 'Username already exists' });
    } catch {
      // continue
    }

    const user = {
      username,
      name,
      password: hashPassword(password),
      avatar: name.charAt(0).toUpperCase(),
      profileImage: '',
      createdAt: Date.now(),
      lastSeen: Date.now(),
      status: 'online',
      typingTo: null,
    };

    await fs.writeFile(userPath, JSON.stringify(user, null, 2));

    const { password: _, ...userWithoutPassword } = user;
    res.json({ success: true, user: userWithoutPassword });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Missing username or password' });

    const userPath = path.join(DATA_DIR, 'users', `${username}.json`);
    try {
      const content = await fs.readFile(userPath, 'utf8');
      const user = JSON.parse(content);

      if (user.password !== hashPassword(password)) {
        return res.status(401).json({ error: 'Invalid password' });
      }

      user.lastSeen = Date.now();
      await fs.writeFile(userPath, JSON.stringify(user, null, 2));

      const { password: _, ...userWithoutPassword } = user;
      res.json({ success: true, user: userWithoutPassword });
    } catch {
      res.status(404).json({ error: 'User not found' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users', async (_req, res) => {
  try {
    const usersDir = path.join(DATA_DIR, 'users');
    const files = await fs.readdir(usersDir);

    const users = await Promise.all(
      files.map(async (file) => {
        const content = await fs.readFile(path.join(usersDir, file), 'utf8');
        const user = JSON.parse(content);
        const { password, ...userWithoutPassword } = user;
        return userWithoutPassword;
      })
    );

    res.json({ success: true, users });
  } catch (error) {
    res.json({ success: true, users: [] });
  }
});

app.get('/api/users/:username', async (req, res) => {
  try {
    const userPath = path.join(DATA_DIR, 'users', `${req.params.username}.json`);
    const content = await fs.readFile(userPath, 'utf8');
    const user = JSON.parse(content);
    const { password, ...userWithoutPassword } = user;
    res.json({ success: true, user: userWithoutPassword });
  } catch (error) {
    res.status(404).json({ error: 'User not found' });
  }
});

app.post('/api/users/:username/status', async (req, res) => {
  try {
    const userPath = path.join(DATA_DIR, 'users', `${req.params.username}.json`);
    const content = await fs.readFile(userPath, 'utf8');
    const user = JSON.parse(content);

    user.status = req.body.status || 'online';
    user.typingTo = req.body.typingTo || null;
    user.lastSeen = Date.now();

    await fs.writeFile(userPath, JSON.stringify(user, null, 2));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ---------- Chats ----------
app.post('/api/chats/:chatId/read', async (req, res) => {
  try {
    const { chatId } = req.params;
    const { username } = req.body;
    const chatPath = path.join(DATA_DIR, 'chats', `${chatId}.json`);

    try {
      const content = await fs.readFile(chatPath, 'utf8');
      const messages = JSON.parse(content);

      messages.forEach((msg) => {
        if (msg.sender !== username) {
          msg.read = true;
          msg.readAt = Date.now();
        }
      });

      await fs.writeFile(chatPath, JSON.stringify(messages, null, 2));
      res.json({ success: true });
    } catch {
      res.json({ success: true });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/chats/:chatId/messages/:messageId', async (req, res) => {
  try {
    const { chatId, messageId } = req.params;
    const chatPath = path.join(DATA_DIR, 'chats', `${chatId}.json`);

    const content = await fs.readFile(chatPath, 'utf8');
    let messages = JSON.parse(content);

    messages = messages.filter((msg) => msg.id != messageId);

    await fs.writeFile(chatPath, JSON.stringify(messages, null, 2));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/chats/:chatId/messages/:messageId', async (req, res) => {
  try {
    const { chatId, messageId } = req.params;
    const { text } = req.body;
    const chatPath = path.join(DATA_DIR, 'chats', `${chatId}.json`);

    const content = await fs.readFile(chatPath, 'utf8');
    const messages = JSON.parse(content);

    const message = messages.find((msg) => msg.id == messageId);
    if (message) {
      message.text = text;
      message.edited = true;
      message.editedAt = Date.now();
    }

    await fs.writeFile(chatPath, JSON.stringify(messages, null, 2));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/chats/:chatId/messages', async (req, res) => {
  try {
    const { chatId } = req.params;
    const message = req.body;
    const chatPath = path.join(DATA_DIR, 'chats', `${chatId}.json`);

    let messages = [];
    try {
      const content = await fs.readFile(chatPath, 'utf8');
      messages = JSON.parse(content);
    } catch {
      // file not exist yet → start new
    }

    messages.push({
      ...message,
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
    });

    await fs.writeFile(chatPath, JSON.stringify(messages, null, 2));
    res.json({ success: true, message });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/chats/:chatId/messages', async (req, res) => {
  try {
    const { chatId } = req.params;
    const chatPath = path.join(DATA_DIR, 'chats', `${chatId}.json`);

    try {
      const content = await fs.readFile(chatPath, 'utf8');
      const messages = JSON.parse(content);
      res.json({ success: true, messages });
    } catch {
      res.json({ success: true, messages: [] });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/chats/:chatId/messages/:messageId/reaction', async (req, res) => {
  try {
    const { chatId, messageId } = req.params;
    const { emoji, username } = req.body;
    const chatPath = path.join(DATA_DIR, 'chats', `${chatId}.json`);

    const content = await fs.readFile(chatPath, 'utf8');
    const messages = JSON.parse(content);

    const message = messages.find((msg) => msg.id == messageId);
    if (message) {
      if (!message.reactions) message.reactions = {};
      if (!message.reactions[emoji]) message.reactions[emoji] = [];

      if (!message.reactions[emoji].includes(username)) {
        message.reactions[emoji].push(username);
      } else {
        message.reactions[emoji] = message.reactions[emoji].filter((u) => u !== username);
        if (message.reactions[emoji].length === 0) {
          delete message.reactions[emoji];
        }
      }
    }

    await fs.writeFile(chatPath, JSON.stringify(messages, null, 2));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ---------- Groups ----------
app.post('/api/groups', async (req, res) => {
  try {
    const { id, name, members, admin } = req.body;
    const groupPath = path.join(DATA_DIR, 'groups', `${id}.json`);

    const group = {
      id,
      name,
      members,
      admin,
      avatar: name.charAt(0).toUpperCase(),
      createdAt: Date.now(),
    };

    await fs.writeFile(groupPath, JSON.stringify(group, null, 2));
    res.json({ success: true, group });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/groups', async (_req, res) => {
  try {
    const groupsDir = path.join(DATA_DIR, 'groups');
    const files = await fs.readdir(groupsDir);

    const groups = await Promise.all(
      files.map(async (file) => {
        const content = await fs.readFile(path.join(groupsDir, file), 'utf8');
        return JSON.parse(content);
      })
    );

    res.json({ success: true, groups });
  } catch {
    res.json({ success: true, groups: [] });
  }
});

app.get('/api/groups/user/:username', async (req, res) => {
  try {
    const groupsDir = path.join(DATA_DIR, 'groups');
    const files = await fs.readdir(groupsDir);

    const groups = await Promise.all(
      files.map(async (file) => {
        const content = await fs.readFile(path.join(groupsDir, file), 'utf8');
        return JSON.parse(content);
      })
    );

    const userGroups = groups.filter((g) => g.members.includes(req.params.username));
    res.json({ success: true, groups: userGroups });
  } catch (error) {
    res.json({ success: true, groups: [] });
  }
});

// ---------- Quantum RNG proxy ----------
app.get('/api/quantum-random/:length', async (req, res) => {
  try {
    const length = parseInt(req.params.length, 10) || 16;

    // Node 18+ כולל fetch מובנה. אם ב-Render גרסת Node נמוכה → עדכן לגרסה או התקן node-fetch.
    const response = await fetch(
      `https://qrng.anu.edu.au/API/jsonI.php?length=${length}&type=uint8`
    );
    const data = await response.json();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: 'Quantum RNG error', fallback: true });
  }
});

// ---------- Health / CORS echo ----------
app.options('/api/_echo', (_req, res) => res.status(204).end()); // בדיקת preflight
app.get('/api/_echo', (req, res) => {
  res.json({ ok: true, origin: req.headers.origin || null, allow: ALLOWED_ORIGINS });
});

app.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    message: 'Quantum Messenger Server is running!',
    version: '2.0.1',
  });
});

// ---------- Start ----------
initDataDir().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Quantum Messenger Server running on port ${PORT}`);
    console.log(`📁 Data directory: ${DATA_DIR}`);
    console.log(`🌐 Allowed origins: ${ALLOWED_ORIGINS.join(', ')}`);
  });
});
