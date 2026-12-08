import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { notificationsApi } from '../services/apiClient';
import type { NotificationItem } from '../types/api';

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list({ unreadOnly, limit: 50 });
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  async function handleMarkRead(notificationId: string) {
    if (busyId) return;
    setBusyId(notificationId);
    setError(null);
    try {
      await notificationsApi.markAsRead(notificationId);
      await loadNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setError(null);
    try {
      await notificationsApi.markAllAsRead();
      await loadNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark all notifications as read.');
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Notifications</h2>
            <p className="card-subtitle">
              {unreadCount} unread notification{unreadCount === 1 ? '' : 's'}
            </p>
          </div>
          <div className="action-row">
            <button
              type="button"
              className={`btn btn-sm ${unreadOnly ? '' : 'btn-secondary'}`}
              onClick={() => setUnreadOnly((prev) => !prev)}
            >
              {unreadOnly ? 'Showing Unread Only' : 'Show Unread Only'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={markingAll || unreadCount === 0}
              onClick={() => void handleMarkAllRead()}
            >
              {markingAll ? 'Marking…' : 'Mark All Read'}
            </button>
          </div>
        </div>

        {error && (
          <div className="status-banner status-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <p className="status-banner status-loading">Loading notifications…</p>
        ) : items.length === 0 ? (
          <p className="card-subtitle">
            {unreadOnly ? 'You have no unread notifications.' : 'No notifications yet.'}
          </p>
        ) : (
          <div className="stack">
            {items.map((n) => (
              <article
                key={n.id}
                className={`subcard ${n.isRead ? '' : 'notification-unread'}`}
              >
                <div className="card-header" style={{ marginBottom: '0.35rem' }}>
                  <div>
                    <strong>{n.title}</strong>
                    {!n.isRead && (
                      <span className="pill" style={{ marginLeft: '0.5rem' }}>
                        UNREAD
                      </span>
                    )}
                    <div className="card-subtitle">
                      {new Date(n.createdAt).toLocaleString()}
                      {n.group ? ` · ${n.group.name}` : ''}
                      {n.financialAccount ? ` · ${n.financialAccount.name}` : ''}
                    </div>
                  </div>
                  <div className="action-row">
                    {n.financialAccountId && (
                      <Link
                        to={`/accounts/${n.financialAccountId}`}
                        className="btn btn-secondary btn-sm"
                      >
                        Open Account
                      </Link>
                    )}
                    {!n.financialAccountId && n.groupId && (
                      <Link to={`/groups/${n.groupId}`} className="btn btn-secondary btn-sm">
                        Open Group
                      </Link>
                    )}
                    {!n.isRead && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busyId === n.id}
                        onClick={() => void handleMarkRead(n.id)}
                      >
                        {busyId === n.id ? 'Saving…' : 'Mark Read'}
                      </button>
                    )}
                  </div>
                </div>
                <p className="body-copy">{n.message}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
