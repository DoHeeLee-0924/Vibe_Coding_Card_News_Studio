import { Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import Explore from './pages/Explore.jsx';
import Analyze from './pages/Analyze.jsx';
import Create from './pages/Create.jsx';
import './App.css';

export default function App() {
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-content">
        <Routes>
          <Route path="/" element={<Navigate to="/explore" replace />} />
          <Route path="/explore" element={<Explore />} />
          <Route path="/analyze" element={<Analyze />} />
          <Route path="/create" element={<Create />} />
        </Routes>
      </main>
    </div>
  );
}
