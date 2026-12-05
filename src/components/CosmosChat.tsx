import { HomeChat } from './HomeChat';

/** The chat as a large surface over the cosmos: the real HomeChat, given room to breathe. */
export function CosmosChat({ onClose }: { onClose: () => void }) {
  return (
    <>
      <div className="cv-scrim" onClick={onClose} />
      <div className="cv-window" style={{ height: 'min(86%, 780px)' }}>
        <div className="cv-win" style={{ height: '100%' }}>
          <div className="cv-win-head">
            <span className="cv-win-title">Chat</span>
            <span className="cv-win-sub">ask, direct, or hand over a task</span>
            <span className="cv-spacer" />
            <button type="button" className="cv-btn" onClick={onClose}>Close</button>
          </div>
          <div className="cv-chat"><HomeChat /></div>
        </div>
      </div>
    </>
  );
}
