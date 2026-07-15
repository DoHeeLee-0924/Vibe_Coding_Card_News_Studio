import { NavLink } from 'react-router-dom';
import './Sidebar.css';

const ICONS = {
  explore: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M15.5 8.5L13.2 13.2L8.5 15.5L10.8 10.8L15.5 8.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  ),
  analyze: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <path d="M4 20V10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M12 20V4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M20 20V14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  create: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <path
        d="M15.5 4.5L19.5 8.5L8.5 19.5H4.5V15.5L15.5 4.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

const NAV_ITEMS = [
  { to: '/explore', label: '탐색', description: '인기 카드뉴스 모음', icon: 'explore' },
  { to: '/analyze', label: '분석', description: '수집한 콘텐츠 분석', icon: 'analyze' },
  { to: '/create', label: '창작', description: '카드뉴스 제작', icon: 'create' },
];

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span className="sidebar-brand-mark">CN</span>
        <span className="sidebar-brand-name">카드뉴스 스튜디오</span>
      </div>
      <nav className="sidebar-nav">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => `sidebar-nav-item${isActive ? ' active' : ''}`}
          >
            <span className="sidebar-nav-icon">{ICONS[item.icon]}</span>
            <span className="sidebar-nav-text">
              <span className="sidebar-nav-label">{item.label}</span>
              <span className="sidebar-nav-desc">{item.description}</span>
            </span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
