import { useState } from 'react';
import PageHeader from '../components/PageHeader.jsx';
import Card from '../components/Card.jsx';
import './Explore.css';

const CARD_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
    <rect x="3" y="3" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

export default function Explore() {
  const [url, setUrl] = useState('');
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState(null);

  async function handleCollect(e) {
    e.preventDefault();
    if (!url.trim()) return;

    setStatus({ type: 'loading', message: '수집 중...' });
    try {
      const res = await fetch('/api/cardnews/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus({ type: 'error', message: data.message ?? '수집에 실패했습니다.' });
        return;
      }
      setStatus(null);
      setUrl('');
    } catch {
      setStatus({ type: 'error', message: '서버에 연결할 수 없습니다.' });
    }
  }

  return (
    <div className="explore-page">
      <PageHeader title="탐색" description="인스타그램 인기 카드뉴스를 모아 이미지로 저장해요." />

      <Card
        icon={CARD_ICON}
        title="카드뉴스 수집"
        description="게시물 URL을 붙여넣으면 이미지를 내려받아 모아둡니다."
      >
        <form className="collect-bar" onSubmit={handleCollect}>
          <input
            type="url"
            className="input-field"
            placeholder="인스타그램 게시물 URL을 입력하세요"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button type="submit" className="btn-primary">
            수집
          </button>
        </form>

        {status && <p className={`collect-status ${status.type}`}>{status.message}</p>}

        <div className="cardnews-grid">
          {items.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon" aria-hidden="true">
                {CARD_ICON}
              </div>
              <p>아직 수집된 카드뉴스가 없습니다.</p>
            </div>
          ) : (
            items.map((item) => (
              <div className="cardnews-item" key={item.id}>
                <img src={item.thumbnail} alt={item.caption ?? ''} />
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
