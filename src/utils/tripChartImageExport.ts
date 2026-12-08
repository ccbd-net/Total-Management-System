import { renderHtmlStringToImageData } from './pdfGenerator.ts';
import { formatBengaliDate, formatTime12Hour, getBengaliDayName, toBengaliDigits } from './formatters.ts';
import { stripRouteNumberPrefix } from './routeSort.ts';
import type { RouteItem, SavedTripChart, Schedule, TripChartSection, Vehicle } from '../types/index.ts';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function renderSavedTripChartToImageFile(params: {
  date: string;
  sections: TripChartSection[];
  savedChart: SavedTripChart | null;
  routes: RouteItem[];
  vehicles: Vehicle[];
  schedulesForDate: Schedule[];
  companyName: string;
  companyLogo?: string;
  format: 'jpeg' | 'png';
}): Promise<{
  fileName: string;
  base64Data: string;
  mimeType: 'image/jpeg' | 'image/png';
  sizeBytes: number;
  totalRows: number;
}> {
  const {
    date,
    sections,
    savedChart,
    routes,
    vehicles,
    schedulesForDate,
    companyName,
    companyLogo,
    format,
  } = params;

  const routeMap: Record<string, RouteItem> = {};
  for (const r of routes) routeMap[r.id] = r;

  const vehicleMap: Record<string, Vehicle> = {};
  for (const v of vehicles) vehicleMap[v.id] = v;

  const schMap: Record<string, Schedule> = {};
  for (const s of schedulesForDate) {
    if (s.date === date && s.direction === 'UP' && s.status !== 'cancelled') {
      schMap[s.id] = s;
    }
  }

  const effectiveSections =
    savedChart && Array.isArray(savedChart.sections) && savedChart.sections.length > 0
      ? savedChart.sections
      : sections;
  const drafts = savedChart?.drafts || {};

  const hasAnyAssigned = effectiveSections.some((sec) =>
    (sec.rows || []).some((row) => {
      const d = drafts[row.id];
      return Boolean(d?.vehicleId || d?.supervisor?.trim() || (d?.scheduleId && schMap[d.scheduleId]));
    })
  );

  let runningSerial = 0;
  const grouped: Array<{
    sectionTitle: string;
    rows: Array<{
      serialBn: string;
      timeText: string;
      vehicleNo: string;
      supervisor: string;
      routeName: string;
      driver: string;
    }>;
  }> = [];

  for (const sec of effectiveSections) {
    const targetRows = (sec.rows || []).filter((row) => {
      if (!hasAnyAssigned) return true;
      const d = drafts[row.id];
      return Boolean(d?.vehicleId || d?.supervisor?.trim() || (d?.scheduleId && schMap[d.scheduleId]));
    });
    if (targetRows.length === 0) continue;

    grouped.push({
      sectionTitle: sec.title,
      rows: targetRows.map((row) => {
        runningSerial += 1;
        const d = drafts[row.id];
        const linkedSch = d?.scheduleId ? schMap[d.scheduleId] : undefined;
        const effRouteId = row.routeId || sec.defaultRouteId || '';
        const routeObj = effRouteId ? routeMap[effRouteId] : undefined;
        const vehObj = d?.vehicleId ? vehicleMap[d.vehicleId] : undefined;
        const fallbackReg =
          linkedSch?.vehicleRegNo && linkedSch.vehicleRegNo !== 'অনির্ধারিত'
            ? linkedSch.vehicleRegNo
            : '';

        return {
          serialBn: toBengaliDigits(runningSerial),
          timeText: formatTime12Hour(row.departureTime),
          vehicleNo: vehObj?.regNo || fallbackReg || 'অনির্ধারিত',
          supervisor: d?.supervisor?.trim() || linkedSch?.supervisor?.trim() || '-',
          routeName: routeObj ? stripRouteNumberPrefix(routeObj.name) : sec.title,
          driver:
            d?.driver?.trim() ||
            linkedSch?.driver?.trim() ||
            vehObj?.driverName?.trim() ||
            '-',
        };
      }),
    });
  }

  const dateBn = formatBengaliDate(date);
  const dayNameBn = getBengaliDayName(date);
  const logoHtml = companyLogo
    ? `<img src="${escapeHtml(companyLogo)}" alt="${escapeHtml(
        companyName
      )}" style="width:34px;height:34px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;background:#ffffff;" />`
    : '';

  const bodyRowsHtml =
    grouped.length === 0
      ? `<tr><td colspan="6" style="border:1px solid #000000;padding:14px;text-align:center;color:#475569;">এই তারিখে কোনো ট্রিপ চার্ট ডাটা পাওয়া যায়নি।</td></tr>`
      : grouped
          .map((grp) => {
            const secHeader =
              grouped.length > 1
                ? `<tr style="background:#e2e8f0;"><td colspan="6" style="border:1px solid #000000;padding:4px 8px;font-weight:800;font-size:11px;color:#000000;">${escapeHtml(
                    grp.sectionTitle
                  )}</td></tr>`
                : '';
            const rowsHtml = grp.rows
              .map(
                (r) => `
                  <tr>
                    <td style="border:1px solid #000000;padding:4px 6px;text-align:center;font-weight:700;">${escapeHtml(
                      r.serialBn
                    )}</td>
                    <td style="border:1px solid #000000;padding:4px 6px;text-align:center;font-weight:700;font-family:monospace;">${escapeHtml(
                      r.timeText
                    )}</td>
                    <td style="border:1px solid #000000;padding:4px 6px;text-align:center;font-weight:800;">${escapeHtml(
                      r.vehicleNo
                    )}</td>
                    <td style="border:1px solid #000000;padding:4px 6px;font-weight:600;">${escapeHtml(
                      r.supervisor
                    )}</td>
                    <td style="border:1px solid #000000;padding:4px 6px;">${escapeHtml(
                      r.routeName
                    )}</td>
                    <td style="border:1px solid #000000;padding:4px 6px;">${escapeHtml(
                      r.driver
                    )}</td>
                  </tr>
                `
              )
              .join('');
            return secHeader + rowsHtml;
          })
          .join('');

  const html = `
    <div style="background:#ffffff;color:#000000;font-family:'Noto Sans Bengali','Plus Jakarta Sans',sans-serif;width:100%;">
      <div style="border-bottom:2px solid #000000;padding-bottom:8px;margin-bottom:10px;text-align:center;">
        <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:4px;">
          ${logoHtml}
          <span style="font-size:18px;font-weight:800;color:#000000;line-height:1.2;">${escapeHtml(
            companyName
          )}</span>
        </div>
        <div style="font-size:13px;font-weight:700;color:#000000;">
          দৈনিক আপ ট্রিপ চার্ট - ${escapeHtml(dateBn)}${
    dayNameBn ? `, ${escapeHtml(dayNameBn)}` : ''
  }
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:11px;color:#000000;background:#ffffff;">
        <thead>
          <tr style="background:#f1f5f9;color:#000000;">
            <th style="border:1px solid #000000;padding:5px 6px;text-align:center;font-weight:800;width:44px;">ক্রম</th>
            <th style="border:1px solid #000000;padding:5px 6px;text-align:center;font-weight:800;width:82px;">সময়</th>
            <th style="border:1px solid #000000;padding:5px 6px;text-align:center;font-weight:800;width:105px;">গাড়ি নাম্বার</th>
            <th style="border:1px solid #000000;padding:5px 6px;text-align:left;font-weight:800;">সুপারভাইজার</th>
            <th style="border:1px solid #000000;padding:5px 6px;text-align:left;font-weight:800;">রুটের নাম</th>
            <th style="border:1px solid #000000;padding:5px 6px;text-align:left;font-weight:800;">ড্রাইভার</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>

      <div style="margin-top:8px;display:flex;justify-content:space-between;font-size:10px;font-weight:700;color:#334155;">
        <span>মোট সারি: ${escapeHtml(toBengaliDigits(runningSerial))} টি</span>
        <span>ডিজিটাল ট্রিপ চার্ট ইমেজ · ${escapeHtml(date)}</span>
      </div>
    </div>
  `;

  const img = await renderHtmlStringToImageData(html, format, 'portrait', 5 * 1024 * 1024);
  const ext = img.mimeType === 'image/jpeg' ? 'jpg' : 'png';
  return {
    fileName: `Trip-Chart-${date}.${ext}`,
    base64Data: img.base64Data,
    mimeType: img.mimeType,
    sizeBytes: img.sizeBytes,
    totalRows: runningSerial,
  };
}
