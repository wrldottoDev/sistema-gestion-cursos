// Plantillas de correo N-03 y N-04 en español e inglés (I18N-13). Estilos en línea y tablas porque los
// clientes de correo ignoran hojas externas (NODE-14). Todo dato se escapa antes de interpolarse (SEC-07).

const HTML_ESCAPES = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

const TEXTS = Object.freeze({
  es: {
    codePending: 'Por asignar',
    labels: {
      code: 'Código',
      name: 'Nombre',
      school: 'Escuela',
      powerCampusName: 'Nombre en Power Campus',
    },
    footer: 'Mensaje automático del Sistema de Gestión de Cursos de la Universidad CENFOTEC.',
    submitted: {
      subject: '[SGC] Nuevo curso para revisión: {code} · {name}',
      title: 'Nuevo curso enviado a revisión',
      lead: 'Un Director de Escuela envió un curso completo para su revisión.',
      action: 'Revisar curso',
    },
    approved: {
      subject: '[SGC] Curso aprobado: {code} · {name}',
      title: 'Curso aprobado',
      lead: 'Desarrollo Curricular aprobó el curso. Puede consultar su detalle en el sistema.',
      action: 'Ver detalle del curso',
    },
  },
  en: {
    codePending: 'To be assigned',
    labels: { code: 'Code', name: 'Name', school: 'School', powerCampusName: 'Power Campus name' },
    footer: 'Automatic message from the Universidad CENFOTEC Course Management System.',
    submitted: {
      subject: '[SGC] New course for review: {code} · {name}',
      title: 'New course submitted for review',
      lead: 'A School Director submitted a complete course for your review.',
      action: 'Review course',
    },
    approved: {
      subject: '[SGC] Course approved: {code} · {name}',
      title: 'Course approved',
      lead: 'Curriculum Development approved the course. You can check its details in the system.',
      action: 'View course details',
    },
  },
});

const PAGE_BY_EVENT = Object.freeze({
  submitted: '/pages/course-review.html',
  approved: '/pages/course-detail.html',
});

function renderRows(rows) {
  return rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 12px;color:#5b6472;font-size:14px;">${escapeHtml(label)}</td>` +
        `<td style="padding:8px 12px;color:#1b2430;font-size:14px;font-weight:600;">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
}

function renderHtml({ title, lead, rows, action, link, footer }) {
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8;padding:24px 0;font-family:Arial,Helvetica,sans-serif;">' +
    '<tr><td align="center"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;">' +
    '<tr><td style="background:#0b2a4a;padding:20px 24px;color:#ffffff;font-size:18px;font-weight:700;">Universidad CENFOTEC</td></tr>' +
    `<tr><td style="padding:24px;"><h1 style="margin:0 0 8px;font-size:20px;color:#0b2a4a;">${escapeHtml(title)}</h1>` +
    `<p style="margin:0 0 16px;font-size:14px;color:#1b2430;">${escapeHtml(lead)}</p>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dfe4ea;border-radius:6px;">${renderRows(rows)}</table>` +
    `<p style="margin:24px 0 0;"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0b5ed7;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;font-size:14px;font-weight:600;">${escapeHtml(action)}</a></p>` +
    `</td></tr><tr><td style="padding:16px 24px;background:#f3f5f8;font-size:12px;color:#5b6472;">${escapeHtml(footer)}</td></tr>` +
    '</table></td></tr></table>'
  );
}

/**
 * Arma asunto, HTML y texto plano del aviso en el idioma del destinatario.
 * @param {'submitted' | 'approved'} event
 * @param {{ language?: string, course: object, schoolName: string, appBaseUrl: string }} data
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildCourseEmail(event, { language, course, schoolName, appBaseUrl }) {
  const texts = TEXTS[language] ?? TEXTS.es;
  const eventTexts = texts[event];
  const code = course.code ?? texts.codePending;
  const link = `${appBaseUrl}${PAGE_BY_EVENT[event]}?id=${course._id.toString()}`; // SEC-07: solo APP_BASE_URL
  const rows = [
    [texts.labels.code, code],
    [texts.labels.name, course.name],
    [texts.labels.school, schoolName],
    // RF-038 CA2: el aviso de aprobación incluye el Nombre en Power Campus.
    ...(event === 'approved' ? [[texts.labels.powerCampusName, course.powerCampusName ?? '']] : []),
  ];
  return {
    subject: eventTexts.subject.replace('{code}', code).replace('{name}', course.name),
    html: renderHtml({ ...eventTexts, rows, link, footer: texts.footer }),
    text: [
      eventTexts.title,
      eventTexts.lead,
      ...rows.map(([label, value]) => `${label}: ${value}`),
      link,
    ].join('\n'),
  };
}
