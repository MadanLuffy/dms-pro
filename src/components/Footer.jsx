export default function Footer() {
  return (
    <footer
      style={{
        borderTop: '1px solid var(--border-color)',
        padding: '0.85rem 1.5rem',
        background: 'var(--bg-surface)',
        fontSize: '0.76rem',
        color: 'var(--text-light)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem',
        marginTop: 'auto',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
        <strong style={{ color: 'var(--text-main)', fontWeight: 800 }}>e-Office DMS</strong>
        <span>·</span>
        <span>ಇ-ಕಚೇರಿ · Electronic File, Green Sheet &amp; Dak Management System</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', fontSize: '0.72rem' }}>
        <span>Paperless Secretariat Workflow</span>
        <span>·</span>
        <span>SHA-256 e-Sign Verified</span>
        <span>·</span>
        <span>© {new Date().getFullYear()} e-Office DMS</span>
      </div>
    </footer>
  );
}
