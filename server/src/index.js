import express from 'express';
import cors from 'cors';

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/cardnews', (req, res) => {
  res.json({ items: [] });
});

app.post('/api/cardnews/collect', (req, res) => {
  res.status(501).json({ error: 'not_implemented', message: '수집 방식이 아직 정의되지 않았습니다.' });
});

app.listen(PORT, () => {
  console.log(`server listening on http://localhost:${PORT}`);
});
