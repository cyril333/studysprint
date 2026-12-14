// ============================================================
// StudySprint - 404 Not Found Page
// ============================================================
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import { FiAlertCircle, FiArrowLeft } from 'react-icons/fi';

export default function NotFound() {
  const { isAuthenticated, user } = useAuth();
  const homePath = isAuthenticated
    ? user?.role === 'admin'
      ? '/admin/dashboard'
      : '/student/dashboard'
    : '/';

  return (
    <>
      {isAuthenticated && <Navbar />}
      <div className="auth-page">
        <div className="auth-card" style={{ textAlign: 'center' }}>
          <div className="auth-header">
            <span className="auth-logo">404</span>
            <h1>Page Not Found</h1>
            <p>The StudySprint route you requested does not exist or has been moved.</p>
          </div>

          <div className="alert alert-error" style={{ justifyContent: 'center', marginBottom: '1.5rem' }}>
            <FiAlertCircle size={18} />
            <span>Error 404 — Resource not found</span>
          </div>

          <Link
            to={homePath}
            className="btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', textDecoration: 'none' }}
          >
            <FiArrowLeft size={16} />
            <span>{isAuthenticated ? 'Return to Dashboard' : 'Return to Home'}</span>
          </Link>
        </div>
      </div>
    </>
  );
}
