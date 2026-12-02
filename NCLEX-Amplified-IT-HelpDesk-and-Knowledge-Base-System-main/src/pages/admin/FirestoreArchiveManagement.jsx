import React, { useState } from 'react';
import { Archive, RefreshCw, ArrowRight, ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchBox } from '../../components/common/SearchBox';
import { EmptyState } from '../../components/common/EmptyState';
import { normalizeCategory } from '../../category-config';
import { firebaseErrorMessage } from '../../firebase';
import { fmt } from '../../data/seed';
import { richTextToPlainText } from '../../components/common/RichTextContent';
import { formatManilaDateTime, isAnnouncementExpired } from '../../data/announcement-time';
import { useAnnouncementClock } from '../../hooks/useAnnouncementClock';

export function FirestoreArchiveManagement({
  data,
  setView,
  setConfirm,
  updateData,
  notify,
  archiveTicket,
  removeTicket,
  updateContent,
  deleteContent
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const now = useAnnouncementClock(data.announcements || []);

  const matches = (text) => String(text || '').toLowerCase().includes(searchTerm.toLowerCase());

  const archivedArticles = (data.articles || [])
    .filter((item) => item.archived === true || item.published === false)
    .filter((item) => matches(`${item.title} ${item.summary} ${item.category}`));

  const archivedFaqs = (data.faqs || [])
    .filter((item) => item.archived === true || item.published === false)
    .filter((item) => matches(`${item.question} ${richTextToPlainText(item.answer)} ${item.category}`));

  const archivedAnnouncements = (data.announcements || [])
    .filter((item) => item.archived === true || item.published === false || isAnnouncementExpired(item, now))
    .filter((item) => matches(`${item.title} ${item.summary} ${richTextToPlainText(item.content)}`));

  const archivedTickets = (data.tickets || [])
    .filter((item) => item.manuallyArchived === true || ['Resolved', 'Closed'].includes(item.status))
    .filter((item) => matches(`${item.id} ${item.subject} ${item.ownerName} ${item.owner}`));

  const handleRestoreTicket = async (ticket) => {
    try {
      await archiveTicket(ticket.id, false);
      notify('Ticket restored successfully.');
    } catch (err) {
      notify(firebaseErrorMessage(err), 'error');
    }
  };

  const handleArchiveTicket = async (ticket) => {
    try {
      await archiveTicket(ticket.id, true);
      notify('Ticket manually archived.');
    } catch (err) {
      notify(firebaseErrorMessage(err), 'error');
    }
  };

  const handleDeleteTicket = (ticket) => {
    setConfirm({
      title: 'Delete this ticket from the system?',
      text: `This permanently deletes ${ticket.id}, its messages, and its related notifications.`,
      confirmLabel: 'Delete Ticket',
      isDanger: true,
      action: async () => {
        try {
          await removeTicket(ticket);
          notify(`Ticket ${ticket.id} deleted.`);
        } catch (err) {
          notify(firebaseErrorMessage(err), 'error');
        } finally {
          setConfirm(null);
        }
      },
      onClose: () => setConfirm(null)
    });
  };

  const handleRestoreRecord = async (type, item) => {
    if (type === 'announcements' && isAnnouncementExpired(item)) {
      notify('Edit the expiration date to a future time before restoring this announcement.', 'error');
      return;
    }

    try {
      if (updateContent) {
        await updateContent(type, item.id, { archived: false, published: true });
      }

      const updated = (data[type] || []).map((entry) =>
        entry.id === item.id ? { ...entry, archived: false, published: true } : entry
      );
      updateData(type, updated);
      notify('Record restored successfully.');
    } catch (err) {
      notify(firebaseErrorMessage(err), 'error');
    }
  };

  const handleDeleteRecord = (type, record, label) => {
    setConfirm({
      title: `Delete this ${label.toLowerCase()}?`,
      text: `This permanently deletes "${record.title || record.question}". No ticket history or other records will be affected.`,
      confirmLabel: `Delete ${label}`,
      isDanger: true,
      action: async () => {
        try {
          if (deleteContent) await deleteContent(type, record.id);
          updateData(type, (data[type] || []).filter((item) => item.id !== record.id));
          notify(`${label} permanently deleted.`);
        } catch (error) {
          notify(firebaseErrorMessage(error), 'error');
        } finally {
          setConfirm(null);
        }
      },
      onClose: () => setConfirm(null)
    });
  };

  const handleDeleteAnnouncement = (announcement) =>
    handleDeleteRecord('announcements', announcement, 'Announcement');

  const renderGroup = (title, items, renderRow) => (
    <section className="panel archive-group-card">
      <div className="panel-heading">
        <div>
          <span className="panel-eyebrow">Archive Category</span>
          <h2 className="panel-title">{title}</h2>
        </div>
        <span className="archive-count-pill">{items.length}</span>
      </div>

      {items.length > 0 ? (
        <div className="archive-rows-list">{items.map(renderRow)}</div>
      ) : (
        <p className="empty-inline-text">No archived {title.toLowerCase()}.</p>
      )}
    </section>
  );

  return (
    <div className="page-container archive-management-page">
      <button
        type="button"
        className="back-button"
        onClick={() => setView('admin-dashboard')}
      >
        <ArrowLeft size={16} /> Back to Admin Overview
      </button>

      <PageHeader
        eyebrow="Data Governance"
        title="Central Archive &amp; Recovery"
        description="Review inactive knowledge articles, hidden FAQs, expired notices, and resolved support tickets."
      />

      <div className="toolbar-strip">
        <SearchBox
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder="Search all archived records..."
          onClear={() => setSearchTerm('')}
        />
      </div>

      <div className="archive-categories-grid">
        {renderGroup('Knowledge Base Articles', archivedArticles, (item) => (
          <div className="archive-item-row" key={item.id}>
            <div className="archive-row-left">
              <Archive size={16} className="archive-icon text-muted" />
              <div>
                <strong>{item.title}</strong>
                <small>{normalizeCategory(item.category)} &bull; {item.published ? 'Archived' : 'Unpublished Draft'}</small>
              </div>
            </div>
            <div className="archive-row-right">
              <button
                type="button"
                className="icon-button"
                onClick={() => setView('admin-article-edit', { articleId: item.id })}
                aria-label={`Edit ${item.title}`}
                title="Edit article"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                className="icon-button button-danger-icon"
                onClick={() => handleDeleteRecord('articles', item, 'Article')}
                aria-label={`Delete ${item.title}`}
                title="Delete article"
              >
                <Trash2 size={16} />
              </button>
              <button
                type="button"
                className="button button-sm button-secondary"
                onClick={() => handleRestoreRecord('articles', item)}
              >
                Restore
              </button>
            </div>
          </div>
        ))}

        {renderGroup('System FAQs', archivedFaqs, (item) => (
          <div className="archive-item-row" key={item.id}>
            <div className="archive-row-left">
              <Archive size={16} className="archive-icon text-muted" />
              <div>
                <strong>{item.question}</strong>
                <small>{normalizeCategory(item.category)}</small>
              </div>
            </div>
            <div className="archive-row-right">
              <button
                type="button"
                className="button button-sm button-secondary"
                onClick={() => handleRestoreRecord('faqs', item)}
              >
                Restore
              </button>
            </div>
          </div>
        ))}

        {renderGroup('Announcements', archivedAnnouncements, (item) => (
          <div className="archive-item-row" key={item.id}>
            <div className="archive-row-left">
              <Archive size={16} className="archive-icon text-muted" />
              <div>
                <strong>{item.title}</strong>
                <small>
                  Published {formatManilaDateTime(item.publishedAt || item.date)}
                  {isAnnouncementExpired(item, now) && ' - Expired'}
                </small>
              </div>
            </div>
            <div className="archive-row-right">
              <button
                type="button"
                className="icon-button"
                onClick={() => setView('admin-announcement-edit', { announcementId: item.id })}
                aria-label={`Edit ${item.title}`}
                title="Edit announcement"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                className="button button-sm button-secondary"
                onClick={() => handleRestoreRecord('announcements', item)}
                disabled={isAnnouncementExpired(item, now)}
                title={isAnnouncementExpired(item, now) ? 'Edit the expiration date before restoring this announcement.' : 'Restore announcement'}
              >
                Restore
              </button>
              <button
                type="button"
                className="icon-button button-danger-icon"
                onClick={() => handleDeleteAnnouncement(item)}
                aria-label={`Delete ${item.title}`}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}

        {renderGroup('Archived Tickets', archivedTickets, (item) => (
          <div className="archive-item-row" key={item.id}>
            <div className="archive-row-left">
              <Archive size={16} className="archive-icon text-muted" />
              <div>
                <strong>{item.subject}</strong>
                <small>
                  {item.id} &bull; {item.ownerName} &bull; {item.status} &bull; {fmt(item.updatedAt)}
                </small>
              </div>
            </div>
            <div className="archive-row-right">
              <button
                type="button"
                className="icon-button"
                onClick={() => setView('ticket-detail', { ticketId: item.id })}
                aria-label={`View ticket ${item.id}`}
              >
                <ArrowRight size={16} />
              </button>
              {item.manuallyArchived !== true && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => handleArchiveTicket(item)}
                  aria-label={`Keep ticket ${item.id} archived`}
                  title="Keep archived if reopened"
                >
                  <Archive size={16} />
                </button>
              )}
              {item.manuallyArchived === true && (
                <button
                  type="button"
                  className="button button-sm button-secondary"
                  onClick={() => handleRestoreTicket(item)}
                >
                  Restore
                </button>
              )}
              <button
                type="button"
                className="icon-button button-danger-icon"
                onClick={() => handleDeleteTicket(item)}
                aria-label={`Delete ticket ${item.id}`}
                title="Delete ticket"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
