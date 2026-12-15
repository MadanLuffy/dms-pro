function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function parseNoteContent(rawContent = '') {
  const str = String(rawContent || '');
  const titleMatch = str.match(/^Title:\s*(.+?)(?:\r?\n\r?\n|$)/i);
  if (titleMatch) {
    const title = titleMatch[1].trim();
    const body = str.slice(titleMatch[0].length).trim();
    return { title, body: body || title };
  }
  return { title: null, body: str };
}

function flattenNotes(notes = [], out = []) {
  for (const n of notes) {
    out.push(n);
    if (n.replies?.length) flattenNotes(n.replies, out);
  }
  return out;
}

export async function generateFilePDFReport(file) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);

  const approvals = (file.approvalMatrix || []).map((m) => ({
    label: m.gate === 'CEO' ? 'Managing Director (MD / CEO)' : (m.departmentName || m.deptId),
    status: m.status,
    reviewedBy: m.reviewedBy || '—',
    timestamp: fmt(m.timestamp),
    comments: m.comments || '—',
  }));

  const allNotes = flattenNotes(file.notes || []).filter((n) => n.status !== 'YELLOW');
  const attachments = file.attachments || [];
  const movements = file.movements || [];

  const approvalRows = approvals
    .map(
      (m, i) => `
      <tr${i === approvals.length - 1 ? ' style="background:#eff6ff;"' : ''}>
        <td style="padding:6px;border:1px solid #cbd5e1;"><strong>${esc(m.label)}</strong></td>
        <td style="padding:6px;border:1px solid #cbd5e1;"><strong>${esc(m.status)}</strong></td>
        <td style="padding:6px;border:1px solid #cbd5e1;">${esc(m.reviewedBy)}</td>
        <td style="padding:6px;border:1px solid #cbd5e1;">${esc(m.timestamp)}</td>
        <td style="padding:6px;border:1px solid #cbd5e1;">${esc(m.comments)}</td>
      </tr>`
    )
    .join('');

  const noteBlocks = allNotes
    .map((n, idx) => {
      const parsed = parseNoteContent(n.content);
      const author = n.author?.name ? `${n.author.name} (${(n.author.role || '').replace(/_/g, ' ')})` : 'Officer';
      return `
      <div style="background:#edf7ef;border-left:3px solid #dc2626;border-bottom:1px solid #bbf7d0;padding:10px 14px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:bold;color:#166534;margin-bottom:4px;">
          <span>Note #${idx + 1}${n.parentId ? ' (Reply)' : ''} · ${esc(fmt(n.createdAt))}</span>
          <span>${n.contentHash ? `e-Sign #${esc(n.contentHash.slice(0, 8))}` : 'LOCKED'}</span>
        </div>
        ${parsed.title ? `<div style="font-size:11px;font-weight:700;color:#0f172a;margin-bottom:3px;">${esc(parsed.title)}</div>` : ''}
        <div style="font-size:11px;color:#1e293b;line-height:1.45;white-space:pre-wrap;">${esc(parsed.body)}</div>
        <div style="font-size:10px;color:#15803d;text-align:right;margin-top:6px;font-weight:600;">
          — ${esc(author)}${n.sentTo ? ` · Forwarded to: ${esc(n.sentTo)}` : ''}
        </div>
      </div>`;
    })
    .join('');

  const tocRows = attachments
    .map(
      (a, idx) => `
      <tr>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">Pg.${esc(a.pageOrder || idx + 1)}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;"><strong>${esc(a.docType || 'CORRESPONDENCE')}</strong></td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">${esc(a.filename)}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">${esc(a.dfaStatus || '—')}</td>
      </tr>`
    )
    .join('');

  const movementRows = movements
    .map(
      (m, idx) => `
      <tr>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">${movements.length - idx}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;"><strong>${esc(m.action.replace(/_/g, ' '))}</strong></td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">${esc(m.fromUserName || m.actorName)}${m.toUserName ? ` → ${esc(m.toUserName)}` : ''}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">${esc(m.details || '—')}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;">${esc(fmt(m.createdAt))}</td>
      </tr>`
    )
    .join('');

  const reportElement = document.createElement('div');
  reportElement.style.position = 'absolute';
  reportElement.style.left = '-9999px';
  reportElement.style.top = '-9999px';
  reportElement.style.width = '820px';
  reportElement.style.padding = '36px';
  reportElement.style.background = '#ffffff';
  reportElement.style.color = '#0f172a';
  reportElement.style.fontFamily = 'Helvetica, Arial, sans-serif';

  reportElement.innerHTML = `
    <div style="background:#002b5c;color:#ffffff;padding:16px 20px;border-bottom:3px solid #f59e0b;margin-bottom:18px;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div style="font-size:11px;color:#fbbf24;font-weight:700;letter-spacing:0.04em;">e-OFFICE · ELECTRONIC FILE DOCKET</div>
        <h1 style="color:#ffffff;font-size:20px;margin:4px 0 0;font-weight:800;">${esc(file.eFileNo || file.refNo)}</h1>
      </div>
      <div style="text-align:right;">
        <div style="background:#f59e0b;color:#0f172a;padding:4px 10px;font-weight:800;border-radius:4px;font-size:11px;display:inline-block;">${esc(file.status)}</div>
        <div style="font-size:10px;color:#cbd5e1;margin-top:4px;">Ref: ${esc(file.refNo)}</div>
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;font-size:11.5px;">
      <tr>
        <td style="padding:6px;background:#f8fafc;font-weight:bold;width:22%;border:1px solid #e2e8f0;">Subject:</td>
        <td style="padding:6px;border:1px solid #e2e8f0;" colspan="3"><strong>${esc(file.subject)}</strong></td>
      </tr>
      <tr>
        <td style="padding:6px;background:#f8fafc;font-weight:bold;border:1px solid #e2e8f0;">Initiated By:</td>
        <td style="padding:6px;border:1px solid #e2e8f0;">${esc(file.creator?.name || '—')} (${esc(file.creator?.departmentName || '—')})</td>
        <td style="padding:6px;background:#f8fafc;font-weight:bold;border:1px solid #e2e8f0;">Currently With:</td>
        <td style="padding:6px;border:1px solid #e2e8f0;"><strong>${esc(file.assignedOfficer?.name || file.creator?.name || '—')}</strong></td>
      </tr>
      <tr>
        <td style="padding:6px;background:#f8fafc;font-weight:bold;border:1px solid #e2e8f0;">Priority / Secrecy:</td>
        <td style="padding:6px;border:1px solid #e2e8f0;">${esc(file.priority)} · ${esc(file.secrecy)}</td>
        <td style="padding:6px;background:#f8fafc;font-weight:bold;border:1px solid #e2e8f0;">Opened On:</td>
        <td style="padding:6px;border:1px solid #e2e8f0;">${esc(fmt(file.createdAt))}</td>
      </tr>
    </table>

    <h3 style="font-size:13px;color:#002b5c;border-bottom:2px solid #93c5fd;padding-bottom:4px;margin-top:18px;">1. Green Note Sheet (Noting History)</h3>
    <div style="margin-bottom:16px;">${noteBlocks || '<p style="font-size:11px;color:#64748b;">No confirmed Green Notes recorded.</p>'}</div>

    <h3 style="font-size:13px;color:#002b5c;border-bottom:2px solid #93c5fd;padding-bottom:4px;margin-top:18px;">2. Approval Matrix</h3>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:10.5px;">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Authority</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Status</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Officer</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Timestamp</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Remarks</th>
        </tr>
      </thead>
      <tbody>${approvalRows || `<tr><td colspan="5" style="padding:6px;border:1px solid #cbd5e1;">Pending approvals</td></tr>`}</tbody>
    </table>

    <h3 style="font-size:13px;color:#002b5c;border-bottom:2px solid #93c5fd;padding-bottom:4px;margin-top:18px;">3. Table of Contents (Correspondence / PUC / DFA)</h3>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:10.5px;">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Page</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Type</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Document Name</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">DFA Status</th>
        </tr>
      </thead>
      <tbody>${tocRows || `<tr><td colspan="4" style="padding:6px;border:1px solid #cbd5e1;">No correspondence attached</td></tr>`}</tbody>
    </table>

    <h3 style="font-size:13px;color:#002b5c;border-bottom:2px solid #93c5fd;padding-bottom:4px;margin-top:18px;">4. File Movement Trail</h3>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:10.5px;">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">#</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Action</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Movement</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Remarks</th>
          <th style="padding:6px;text-align:left;border:1px solid #cbd5e1;">Timestamp</th>
        </tr>
      </thead>
      <tbody>${movementRows || `<tr><td colspan="5" style="padding:6px;border:1px solid #cbd5e1;">No movements recorded</td></tr>`}</tbody>
    </table>

    <div style="margin-top:20px;padding-top:10px;border-top:1px solid #cbd5e1;font-size:10px;color:#64748b;display:flex;justify-content:space-between;">
      <span>Generated: ${esc(new Date().toLocaleString())}</span>
      <span>e-Office DMS · Official File Docket</span>
    </div>
  `;

  document.body.appendChild(reportElement);

  try {
    const canvas = await html2canvas(reportElement, { scale: 2, useCORS: true });
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 10;
    const imgWidth = pageWidth - margin * 2;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = margin;

    pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
    heightLeft -= pageHeight - margin * 2;

    while (heightLeft > 0) {
      position = margin - (imgHeight - heightLeft);
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
      heightLeft -= pageHeight - margin * 2;
    }

    const safeRefNo = String(file.refNo || 'report').replace(/[<>:"/\\|?*]+/g, '_');
    pdf.save(`eOffice_Docket_${safeRefNo}.pdf`);
  } catch (err) {
    console.error('PDF Export Error:', err);
    throw new Error('PDF export failed');
  } finally {
    document.body.removeChild(reportElement);
  }
}

/** Green Sheet PDF: authentic NIC e-Office Green Sheet look with red margin line & e-Sign hashes. */
export async function generateNotesSheetPDF(file) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF('p', 'mm', 'a4');
  const pageWidth = 210;
  const pageHeight = 297;
  const leftMarginRule = 24;
  const margin = 28;
  const rightMargin = 16;
  const maxWidth = pageWidth - margin - rightMargin;
  const state = { y: 18 };

  const paintGreenSheetBackground = () => {
    pdf.setFillColor(235, 247, 236);
    pdf.rect(0, 0, pageWidth, pageHeight, 'F');
    pdf.setDrawColor(220, 38, 38);
    pdf.setLineWidth(0.35);
    pdf.line(leftMarginRule, 10, leftMarginRule, pageHeight - 10);
  };

  paintGreenSheetBackground();

  const ensureSpace = (needed) => {
    if (state.y + needed <= pageHeight - 18) return;
    pdf.addPage();
    paintGreenSheetBackground();
    state.y = 18;
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(8.5);
    pdf.setTextColor(22, 101, 52);
    const cont = pdf.splitTextToSize(`${file.eFileNo || file.refNo} — ${file.subject} (contd.)`, maxWidth);
    pdf.text(cont, margin, state.y);
    state.y += cont.length * 4 + 5;
    pdf.setDrawColor(187, 247, 208);
    pdf.line(margin, state.y - 2, pageWidth - rightMargin, state.y - 2);
    pdf.setTextColor(15, 23, 42);
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(22, 101, 52);
  pdf.text('e-OFFICE · GREEN NOTE SHEET', margin, state.y);
  state.y += 6;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(file.subject || 'Untitled File', maxWidth);
  pdf.text(titleLines, margin, state.y);
  state.y += titleLines.length * 6.5 + 2;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`eFile No: ${file.eFileNo || file.refNo || ''}   |   Ref: ${file.refNo || ''}`, margin, state.y);
  state.y += 5;

  pdf.setDrawColor(22, 101, 52);
  pdf.setLineWidth(0.5);
  pdf.line(margin, state.y, pageWidth - rightMargin, state.y);
  state.y += 8;

  const rootNotes = (file.notes || []).filter((n) => !n.parentId && n.status !== 'YELLOW');

  if (!rootNotes.length) {
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(11);
    pdf.setTextColor(71, 85, 105);
    pdf.text('No confirmed Green Notes recorded on this file.', margin, state.y);
  } else {
    const renderNote = (note, depth, label) => {
      if (note.status === 'YELLOW') return;
      const indent = Math.min(depth, 4) * 5;
      const x = margin + indent;
      const width = maxWidth - indent;

      const author = note.author?.name || 'Officer';
      const role = (note.author?.role || '').replace(/_/g, ' ');
      const headerLine = pdf.splitTextToSize(
        `${label} · ${author}${role ? ` (${role})` : ''} · ${fmt(note.createdAt)}`,
        width
      );
      const parsed = parseNoteContent(note.content);
      const parsedTitleLines = parsed.title ? pdf.splitTextToSize(`Heading: ${parsed.title}`, width) : [];
      const bodyLines = pdf.splitTextToSize(parsed.body || '(empty note)', width);
      const sentToLine = note.sentTo ? pdf.splitTextToSize(`Marked to: ${note.sentTo}`, width) : [];
      const hashLine = note.contentHash ? [`Digitally Verified · e-Sign #${note.contentHash.slice(0, 12)}`] : [];

      const blockH =
        headerLine.length * 4.5 +
        (parsedTitleLines.length ? parsedTitleLines.length * 4.8 + 2 : 0) +
        bodyLines.length * 5 +
        (sentToLine.length ? sentToLine.length * 4.2 + 2 : 0) +
        (hashLine.length ? 5 : 0) +
        10;

      ensureSpace(blockH);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(21, 128, 61);
      pdf.text(headerLine, x, state.y);
      state.y += headerLine.length * 4.5 + 2;

      if (parsedTitleLines.length) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(parsedTitleLines, x, state.y);
        state.y += parsedTitleLines.length * 4.8 + 2;
      }

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text(bodyLines, x, state.y);
      state.y += bodyLines.length * 5 + 2;

      if (sentToLine.length) {
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(8.5);
        pdf.setTextColor(71, 85, 105);
        pdf.text(sentToLine, x, state.y);
        state.y += sentToLine.length * 4.2 + 2;
      }

      if (hashLine.length) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(22, 101, 52);
        pdf.text(hashLine[0], x, state.y);
        state.y += 5;
      }

      state.y += 2;
      pdf.setDrawColor(187, 247, 208);
      pdf.setLineWidth(0.3);
      pdf.line(x, state.y, pageWidth - rightMargin, state.y);
      state.y += 5;
    };

    const renderReplies = (replies, depth) => {
      for (const r of replies || []) {
        renderNote(r, depth, 'Reply');
        if (r.replies?.length) renderReplies(r.replies, depth + 1);
      }
    };

    rootNotes.forEach((note, index) => {
      renderNote(note, 0, `Note #${index + 1}`);
      renderReplies(note.replies || [], 1);
    });
  }

  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(8.5);
  pdf.setTextColor(22, 101, 52);
  pdf.text(`e-Office Green Note Sheet · ${file.eFileNo || file.refNo || ''}`, margin, pageHeight - 10);

  const safeName = String(file.refNo || file.subject || 'notes')
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .trim()
    .slice(0, 60);
  pdf.save(`eOffice_GreenSheet_${safeName}.pdf`);
}
