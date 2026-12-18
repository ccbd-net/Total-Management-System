import { renderHtmlStringToImageData } from './pdfGenerator.ts';
import {
  formatBengaliDate,
  formatTime12Hour,
  getBengaliDayName,
  getBengaliDayPeriod,
  toBengaliDigits,
} from './formatters.ts';
import { stripRouteNumberPrefix } from './routeSort.ts';
import type { RouteItem, SavedTripChart, Schedule, TripChartSection, Vehicle } from '../types/index.ts';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseChartTimeToMinutes(timeStr: string): number {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 9999;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const p = m[3].toUpperCase();
  if (p === 'AM') {
    if (h === 12) h = 0;
  } else if (h !== 12) {
    h += 12;
  }
  return h * 60 + min;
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
  direction?: 'UP' | 'DOWN';
}): Promise<{
  fileName: string;
  base64Data: string;
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png';
  sizeBytes: number;
  totalRows: number;
  upRows: number;
  downRows: number;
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
    direction = 'UP',
  } = params;

  const routeMap: Record<string, RouteItem> = {};
  for (const r of routes) routeMap[r.id] = r;

  const vehicleMap: Record<string, Vehicle> = {};
  for (const v of vehicles) vehicleMap[v.id] = v;

  const dateBn = formatBengaliDate(date);
  const dayNameBn = getBengaliDayName(date);
  const logoHtml = companyLogo
    ? `<img src="${escapeHtml(companyLogo)}" alt="${escapeHtml(
        companyName
      )}" style="width:38px;height:38px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;background:#ffffff;" />`
    : '';

  const tdBase =
    'border-right:1px solid #000000;border-bottom:1px solid #000000;padding:7px 7px 11px 7px;font-size:13.5px;line-height:1.45;vertical-align:middle;';
  const thBase =
    'border-right:1px solid #000000;border-bottom:1.5px solid #000000;padding:8px 7px 11px 7px;font-size:13px;line-height:1.35;font-weight:800;vertical-align:middle;';

  const buildRowsHtml = (
    rows: Array<{
      serialBn: string;
      prohor: string;
      timeText: string;
      vehicleNo: string;
      supervisor: string;
      routeName: string;
      driver: string;
    }>
  ) =>
    rows
      .map(
        (r, idx) => `
          <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
            <td style="${tdBase}text-align:center;font-weight:700;color:#0f172a;">${escapeHtml(
              r.serialBn
            )}</td>
            <td style="${tdBase}text-align:center;font-weight:800;color:#0f172a;white-space:nowrap;">${escapeHtml(
              r.prohor
            )}</td>
            <td style="${tdBase}text-align:center;font-weight:800;color:#15803d;font-family:monospace;white-space:nowrap;">${escapeHtml(
              r.timeText
            )}</td>
            <td style="${tdBase}text-align:center;font-weight:800;color:#dc2626;white-space:nowrap;">${escapeHtml(
              r.vehicleNo
            )}</td>
            <td style="${tdBase}text-align:left;font-weight:800;color:#1d4ed8;">${escapeHtml(
              r.supervisor
            )}</td>
            <td style="${tdBase}text-align:left;font-weight:600;color:#0f172a;">${escapeHtml(
              r.routeName
            )}</td>
            <td style="${tdBase}text-align:left;font-weight:600;color:#0f172a;">${escapeHtml(
              r.driver
            )}</td>
          </tr>
        `
      )
      .join('');

  if (direction === 'DOWN') {
    const downSchedules = schedulesForDate
      .filter((s) => s.date === date && s.direction === 'DOWN' && s.status !== 'cancelled')
      .sort((a, b) => {
        const diff = parseChartTimeToMinutes(a.departureTime) - parseChartTimeToMinutes(b.departureTime);
        if (diff !== 0) return diff;
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });

    const downRows = downSchedules.map((s, idx) => {
      const vehObj = s.vehicleId ? vehicleMap[s.vehicleId] : undefined;
      const routeObj = s.routeId ? routeMap[s.routeId] : undefined;
      return {
        serialBn: toBengaliDigits(idx + 1),
        prohor: getBengaliDayPeriod(s.departureTime),
        timeText: formatTime12Hour(s.departureTime),
        vehicleNo: s.vehicleRegNo || vehObj?.regNo || 'অনির্ধারিত',
        supervisor: s.supervisor?.trim() || '-',
        routeName: stripRouteNumberPrefix(routeObj?.name || s.routeName || '-'),
        driver: s.driver?.trim() || vehObj?.driverName?.trim() || '-',
      };
    });

    const downBodyHtml =
      downRows.length === 0
        ? `<tr><td colspan="7" style="${tdBase}padding:16px 10px 18px 10px;text-align:center;color:#475569;">এই তারিখে এখনো কোনো ডাউন (ফিরতি) ট্রিপ তৈরি হয়নি।</td></tr>`
        : buildRowsHtml(downRows);

    const html = `
      <div style="background:#ffffff;color:#000000;font-family:'Noto Sans Bengali','Plus Jakarta Sans',sans-serif;width:100%;">
        <div style="border-bottom:2px solid #000000;padding-bottom:8px;margin-bottom:10px;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:4px;">
            ${logoHtml}
            <span style="font-size:20px;font-weight:800;color:#000000;line-height:1.25;">${escapeHtml(
              companyName
            )}</span>
          </div>
          <div style="font-size:14px;font-weight:700;color:#000000;line-height:1.35;">
            দৈনিক ডাউন ট্রিপ চার্ট (ফিরতি ট্রিপ) - ${escapeHtml(dateBn)}${
      dayNameBn ? `, ${escapeHtml(dayNameBn)}` : ''
    }
          </div>
        </div>

        <table class="no-excel-table" style="width:100%;border-collapse:separate;border-spacing:0;border-top:1.5px solid #000000;border-left:1.5px solid #000000;font-size:13.5px;color:#000000;background:#ffffff;">
          <thead>
            <tr style="background:#e0f2fe;color:#000000;">
              <th style="${thBase}text-align:center;width:44px;">ক্রম</th>
              <th style="${thBase}text-align:center;width:68px;">প্রহর</th>
              <th style="${thBase}text-align:center;width:92px;">সময়</th>
              <th style="${thBase}text-align:center;width:108px;">গাড়ি নাম্বার</th>
              <th style="${thBase}text-align:left;">সুপারভাইজার</th>
              <th style="${thBase}text-align:left;">রুটের নাম</th>
              <th style="${thBase}text-align:left;">ড্রাইভার</th>
            </tr>
          </thead>
          <tbody>
            ${downBodyHtml}
          </tbody>
        </table>

        <div style="margin-top:8px;display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;color:#334155;">
          <span>মোট ডাউন / ফিরতি ট্রিপ: ${escapeHtml(toBengaliDigits(downRows.length))} টি</span>
          <span>ডিজিটাল ডাউন ট্রিপ চার্ট ইমেজ · ${escapeHtml(date)}</span>
        </div>
      </div>
    `;

    const img = await renderHtmlStringToImageData(html, format, 'portrait', 5 * 1024 * 1024);
    const ext = img.mimeType === 'image/jpeg' ? 'jpg' : 'png';
    return {
      fileName: `DOWN-Trip-Chart-${date}.${ext}`,
      base64Data: img.base64Data,
      dataUrl: img.dataUrl,
      mimeType: img.mimeType,
      sizeBytes: img.sizeBytes,
      totalRows: downRows.length,
      upRows: 0,
      downRows: downRows.length,
    };
  }

  // UP Direction Chart
  const upSchedules = schedulesForDate
    .filter((s) => s.date === date && s.direction === 'UP' && s.status !== 'cancelled')
    .sort((a, b) => parseChartTimeToMinutes(a.departureTime) - parseChartTimeToMinutes(b.departureTime));

  const schMap: Record<string, Schedule> = {};
  for (const s of upSchedules) {
    schMap[s.id] = s;
  }

  const effectiveSections =
    savedChart && Array.isArray(savedChart.sections) && savedChart.sections.length > 0
      ? savedChart.sections
      : sections;
  const drafts = savedChart?.drafts || {};
  const consumedUpIds = new Set<string>();

  const findMatchedSchedule = (
    row: { id: string; departureTime: string; routeId?: string },
    defaultRouteId?: string
  ): Schedule | undefined => {
    const d = drafts[row.id];
    if (d?.scheduleId && schMap[d.scheduleId] && !consumedUpIds.has(d.scheduleId)) {
      return schMap[d.scheduleId];
    }
    const effRouteId = row.routeId || defaultRouteId || '';
    return upSchedules.find((s) => {
      if (consumedUpIds.has(s.id)) return false;
      if (s.departureTime.trim() !== row.departureTime.trim()) return false;
      if (effRouteId && s.routeId !== effRouteId) return false;
      return true;
    });
  };

  let hasAnyAssigned = false;
  for (const sec of effectiveSections) {
    for (const row of sec.rows || []) {
      const d = drafts[row.id];
      const matched = findMatchedSchedule(row, sec.defaultRouteId);
      if (d?.vehicleId || d?.supervisor?.trim() || matched) {
        hasAnyAssigned = true;
        break;
      }
    }
    if (hasAnyAssigned) break;
  }

  let runningSerial = 0;
  let upRowsCount = 0;
  const grouped: Array<{
    sectionTitle: string;
    rows: Array<{
      serialBn: string;
      prohor: string;
      timeText: string;
      vehicleNo: string;
      supervisor: string;
      routeName: string;
      driver: string;
    }>;
  }> = [];

  for (const sec of effectiveSections) {
    const rowItems: Array<{
      serialBn: string;
      prohor: string;
      timeText: string;
      vehicleNo: string;
      supervisor: string;
      routeName: string;
      driver: string;
    }> = [];

    for (const row of sec.rows || []) {
      const d = drafts[row.id];
      const matchedSched = findMatchedSchedule(row, sec.defaultRouteId);
      const isRowPopulated = Boolean(
        d?.vehicleId || d?.supervisor?.trim() || matchedSched
      );
      if (hasAnyAssigned && !isRowPopulated) continue;
      if (!hasAnyAssigned && !savedChart) continue;

      if (matchedSched) {
        consumedUpIds.add(matchedSched.id);
      }

      runningSerial += 1;
      upRowsCount += 1;

      const effRouteId = matchedSched?.routeId || row.routeId || sec.defaultRouteId || '';
      const routeObj = effRouteId ? routeMap[effRouteId] : undefined;
      const vehId = matchedSched?.vehicleId || d?.vehicleId || '';
      const vehObj = vehId ? vehicleMap[vehId] : undefined;
      const fallbackReg =
        matchedSched?.vehicleRegNo && matchedSched.vehicleRegNo !== 'অনির্ধারিত'
          ? matchedSched.vehicleRegNo
          : '';
      const rawDepartureTime = matchedSched?.departureTime || row.departureTime;

      rowItems.push({
        serialBn: toBengaliDigits(runningSerial),
        prohor: getBengaliDayPeriod(rawDepartureTime),
        timeText: formatTime12Hour(rawDepartureTime),
        vehicleNo: vehObj?.regNo || fallbackReg || 'অনির্ধারিত',
        supervisor:
          d?.supervisor?.trim() || matchedSched?.supervisor?.trim() || '-',
        routeName: routeObj
          ? stripRouteNumberPrefix(routeObj.name)
          : matchedSched?.routeName
          ? stripRouteNumberPrefix(matchedSched.routeName)
          : sec.title,
        driver:
          d?.driver?.trim() ||
          matchedSched?.driver?.trim() ||
          vehObj?.driverName?.trim() ||
          '-',
      });
    }

    if (rowItems.length > 0) {
      grouped.push({
        sectionTitle: sec.title,
        rows: rowItems,
      });
    }
  }

  // Include any extra UP schedules for this date that weren't matched to template rows
  const extraUpSchedules = upSchedules.filter((s) => !consumedUpIds.has(s.id));
  if (extraUpSchedules.length > 0) {
    const extraRows = extraUpSchedules.map((s) => {
      runningSerial += 1;
      upRowsCount += 1;
      const vehObj = s.vehicleId ? vehicleMap[s.vehicleId] : undefined;
      const routeObj = s.routeId ? routeMap[s.routeId] : undefined;
      return {
        serialBn: toBengaliDigits(runningSerial),
        prohor: getBengaliDayPeriod(s.departureTime),
        timeText: formatTime12Hour(s.departureTime),
        vehicleNo: s.vehicleRegNo || vehObj?.regNo || 'অনির্ধারিত',
        supervisor: s.supervisor?.trim() || '-',
        routeName: stripRouteNumberPrefix(routeObj?.name || s.routeName || '-'),
        driver: s.driver?.trim() || vehObj?.driverName?.trim() || '-',
      };
    });
    grouped.push({
      sectionTitle: grouped.length > 0 ? 'অতিরিক্ত আপ ট্রিপ' : 'আপ ট্রিপ তালিকা',
      rows: extraRows,
    });
  }

  const bodyRowsHtml =
    grouped.length === 0
      ? `<tr><td colspan="7" style="${tdBase}padding:16px 10px 18px 10px;text-align:center;color:#475569;">এই তারিখে এখনো কোনো আপ ট্রিপ চার্ট তৈরি হয়নি।</td></tr>`
      : grouped
          .map((grp) => {
            const secHeader =
              grouped.length > 1
                ? `<tr style="background:#e2e8f0;"><td colspan="7" style="${tdBase}padding:6px 8px 9px 8px;font-weight:800;font-size:13px;color:#000000;">${escapeHtml(
                    grp.sectionTitle
                  )}</td></tr>`
                : '';
            return secHeader + buildRowsHtml(grp.rows);
          })
          .join('');

  const html = `
    <div style="background:#ffffff;color:#000000;font-family:'Noto Sans Bengali','Plus Jakarta Sans',sans-serif;width:100%;">
      <div style="border-bottom:2px solid #000000;padding-bottom:8px;margin-bottom:10px;text-align:center;">
        <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:4px;">
          ${logoHtml}
          <span style="font-size:20px;font-weight:800;color:#000000;line-height:1.25;">${escapeHtml(
            companyName
          )}</span>
        </div>
        <div style="font-size:14px;font-weight:700;color:#000000;line-height:1.35;">
          দৈনিক আপ ট্রিপ চার্ট - ${escapeHtml(dateBn)}${
    dayNameBn ? `, ${escapeHtml(dayNameBn)}` : ''
  }
        </div>
      </div>

      <table class="no-excel-table" style="width:100%;border-collapse:separate;border-spacing:0;border-top:1.5px solid #000000;border-left:1.5px solid #000000;font-size:13.5px;color:#000000;background:#ffffff;">
        <thead>
          <tr style="background:#f1f5f9;color:#000000;">
            <th style="${thBase}text-align:center;width:44px;">ক্রম</th>
            <th style="${thBase}text-align:center;width:68px;">প্রহর</th>
            <th style="${thBase}text-align:center;width:92px;">সময়</th>
            <th style="${thBase}text-align:center;width:108px;">গাড়ি নাম্বার</th>
            <th style="${thBase}text-align:left;">সুপারভাইজার</th>
            <th style="${thBase}text-align:left;">রুটের নাম</th>
            <th style="${thBase}text-align:left;">ড্রাইভার</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>

      <div style="margin-top:8px;display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;color:#334155;">
        <span>মোট আপ ট্রিপ: ${escapeHtml(toBengaliDigits(upRowsCount))} টি</span>
        <span>ডিজিটাল আপ ট্রিপ চার্ট ইমেজ · ${escapeHtml(date)}</span>
      </div>
    </div>
  `;

  const img = await renderHtmlStringToImageData(html, format, 'portrait', 5 * 1024 * 1024);
  const ext = img.mimeType === 'image/jpeg' ? 'jpg' : 'png';
  return {
    fileName: `UP-Trip-Chart-${date}.${ext}`,
    base64Data: img.base64Data,
    dataUrl: img.dataUrl,
    mimeType: img.mimeType,
    sizeBytes: img.sizeBytes,
    totalRows: upRowsCount,
    upRows: upRowsCount,
    downRows: 0,
  };
}

