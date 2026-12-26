import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import rateLimit from 'express-rate-limit';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const required = ['DATABASE_URL','SESSION_SECRET','ADMIN_USERNAME','ADMIN_PASSWORD_HASH'];
for (const key of required) if (!process.env[key]) {
  console.error(`Missing required environment variable: ${key}`);
  process.exit(1);
}
if (process.env.SESSION_SECRET.length < 32) {
  console.error('SESSION_SECRET must be at least 32 characters.');
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const PgSession = connectPgSimple(session);

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '30kb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  name: 'ssk.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 2 * 60 * 60 * 1000 }
}));
app.use('/api/admin/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false }));
app.use('/api/orders', rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false }));

const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const adminOnly = (req,res,next) => req.session?.admin ? next() : res.status(401).json({ error: 'Vui lòng đăng nhập ADMIN.' });
const clean = (v, max=160) => String(v ?? '').trim().slice(0,max);
const money = n => Number.isSafeInteger(n) && n > 0;

app.get('/api/config', (req,res) => res.json({
  shopName: process.env.SHOP_NAME || 'SSK GAMING',
  bankName: process.env.BANK_NAME || 'Chưa cấu hình',
  bankAccountName: process.env.BANK_ACCOUNT_NAME || 'Chưa cấu hình',
  bankAccountNumber: process.env.BANK_ACCOUNT_NUMBER || '',
  supportUrl: process.env.SUPPORT_URL || ''
}));

app.get('/api/products', asyncRoute(async (req,res) => {
  const q = await pool.query('SELECT id,name,category,description,price_vnd FROM products WHERE active=TRUE ORDER BY id');
  res.json(q.rows);
}));

app.post('/api/orders', asyncRoute(async (req,res) => {
  const customer = clean(req.body.customerName,100);
  const contact = clean(req.body.contact,120);
  const gameId = clean(req.body.gameId,100);
  const note = clean(req.body.note,500);
  const cart = Array.isArray(req.body.items) ? req.body.items : [];
  if (!customer || !contact || cart.length < 1 || cart.length > 20) return res.status(400).json({error:'Thông tin đặt hàng chưa hợp lệ.'});
  const ids = [...new Set(cart.map(x => Number(x.productId)).filter(Number.isSafeInteger))];
  if (!ids.length || ids.length !== cart.length) return res.status(400).json({error:'Danh sách sản phẩm không hợp lệ.'});
  const result = await pool.query('SELECT id,name,price_vnd FROM products WHERE active=TRUE AND id=ANY($1::bigint[])', [ids]);
  if (result.rows.length !== ids.length) return res.status(400).json({error:'Có sản phẩm không còn bán.'});
  const byId = new Map(result.rows.map(p => [String(p.id),p]));
  let total = 0;
  const items = [];
  for (const entry of cart) {
    const p = byId.get(String(Number(entry.productId)));
    const qty = Number(entry.quantity);
    if (!p || !Number.isInteger(qty) || qty < 1 || qty > 10) return res.status(400).json({error:'Số lượng không hợp lệ.'});
    total += Number(p.price_vnd) * qty;
    items.push({productId:p.id,name:p.name,unitPrice:Number(p.price_vnd),quantity:qty});
  }
  if (!money(total) || total > 100000000) return res.status(400).json({error:'Tổng tiền không hợp lệ.'});
  const code = 'SSK' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
  const saved = await pool.query(
    `INSERT INTO orders(order_code,customer_name,contact,game_id,note,items,total_vnd)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING order_code,total_vnd,status,created_at`,
    [code,customer,contact,gameId,note,JSON.stringify(items),total]
  );
  res.status(201).json(saved.rows[0]);
}));

app.get('/api/orders/:code', asyncRoute(async (req,res) => {
  const code = clean(req.params.code,40);
  const q = await pool.query('SELECT order_code,total_vnd,status,created_at,paid_at,updated_at FROM orders WHERE order_code=$1',[code]);
  if (!q.rowCount) return res.status(404).json({error:'Không tìm thấy đơn hàng.'});
  res.json(q.rows[0]);
}));

app.post('/api/admin/login', asyncRoute(async (req,res) => {
  const username = clean(req.body.username,80);
  const password = String(req.body.password ?? '');
  const okUser = crypto.timingSafeEqual(Buffer.from(username.padEnd(80,' ').slice(0,80)),Buffer.from(String(process.env.ADMIN_USERNAME).padEnd(80,' ').slice(0,80)));
  const okPass = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH);
  if (!okUser || !okPass) return res.status(401).json({error:'Tên đăng nhập hoặc mật khẩu không đúng.'});
  req.session.regenerate(err => {
    if (err) return res.status(500).json({error:'Không thể tạo phiên đăng nhập.'});
    req.session.admin = true;
    req.session.save(() => res.json({ok:true}));
  });
}));
app.post('/api/admin/logout', adminOnly, (req,res) => req.session.destroy(() => res.json({ok:true})));
app.get('/api/admin/orders', adminOnly, asyncRoute(async (req,res) => {
  const q = await pool.query('SELECT order_code,customer_name,contact,game_id,note,items,total_vnd,status,created_at,paid_at FROM orders ORDER BY created_at DESC LIMIT 200');
  res.json(q.rows);
}));
app.post('/api/admin/orders/:code/confirm-paid', adminOnly, asyncRoute(async (req,res) => {
  const code = clean(req.params.code,40);
  const q = await pool.query(
    `UPDATE orders SET status='paid',paid_at=NOW(),updated_at=NOW()
     WHERE order_code=$1 AND status='pending_payment'
     RETURNING order_code,status,paid_at`, [code]
  );
  if (!q.rowCount) return res.status(409).json({error:'Đơn không tồn tại hoặc không còn chờ thanh toán.'});
  res.json(q.rows[0]);
}));

app.use(express.static(path.join(__dirname,'public')));
app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,req,res,next) => {
  console.error(err);
  res.status(500).json({error:'Có lỗi máy chủ. Vui lòng thử lại sau.'});
});
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`SSK GAMING server listening on ${port}`));
