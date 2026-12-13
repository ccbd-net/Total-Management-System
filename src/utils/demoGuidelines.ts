import type { DemoPortalConfig } from '../types/index.ts';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPrintableGuideDocument(options: {
  title: string;
  audienceBadge: string;
  subtitle: string;
  companyName: string;
  demoConfig?: DemoPortalConfig;
  customNote?: string;
  sectionsHtml: string;
}): string {
  const { title, audienceBadge, subtitle, companyName, demoConfig, customNote, sectionsHtml } =
    options;
  const ownerName = demoConfig?.ownerName || 'Data&Code সাপোর্ট টিম';
  const ownerPhone = demoConfig?.ownerPhone || '01711-000000';
  const whatsappNumber = demoConfig?.whatsappNumber || ownerPhone;
  const portalUrl =
    demoConfig?.externalUrl ||
    (typeof window !== 'undefined' ? window.location.href : 'https://data-cord-bus-counter-1766.ai.studio/?company=transport-org');
  const cleanCustomNote = (customNote || '').trim();

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — ${escapeHtml(companyName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Bengali", Arial, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
      line-height: 1.6;
    }
    .page {
      max-width: 860px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 12px 28px rgba(15, 23, 42, 0.08);
    }
    .accent-bar {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      height: 6px;
    }
    .accent-bar div:nth-child(1) { background: #dc2626; }
    .accent-bar div:nth-child(2) { background: #eab308; }
    .accent-bar div:nth-child(3) { background: #16a34a; }
    .accent-bar div:nth-child(4) { background: #2563eb; }
    .header {
      padding: 22px 24px;
      background: linear-gradient(180deg, #f8fafc 0%, #e2e8f0 100%);
      border-bottom: 1px solid #cbd5e1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .kicker {
      font-size: 12px;
      font-weight: 800;
      color: #1d4ed8;
      letter-spacing: 0.02em;
    }
    h1 {
      margin: 4px 0 4px;
      font-size: 22px;
      color: #0f172a;
      line-height: 1.3;
    }
    .subtitle {
      margin: 0;
      font-size: 13px;
      color: #334155;
      font-weight: 600;
    }
    .print-btn {
      padding: 10px 16px;
      border-radius: 999px;
      border: 1px solid #1e40af;
      background: #1d4ed8;
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .content {
      padding: 22px 24px;
    }
    .section {
      margin-bottom: 24px;
    }
    .section h2 {
      margin: 0 0 10px;
      padding-bottom: 6px;
      font-size: 16px;
      color: #1e3a8a;
      border-bottom: 1px solid #e2e8f0;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 12px;
    }
    .card {
      padding: 12px 14px;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      background: #f8fafc;
    }
    .card h3 {
      margin: 0 0 6px;
      font-size: 14px;
      color: #0f172a;
    }
    .card p, .card li {
      margin: 0;
      font-size: 13px;
      color: #334155;
    }
    .card ul {
      margin: 6px 0 0;
      padding-left: 18px;
    }
    .card li + li {
      margin-top: 4px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 9px 10px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #eff6ff;
      color: #1e3a8a;
      font-weight: 800;
    }
    .custom-note {
      padding: 14px 16px;
      border-radius: 12px;
      border: 1px solid #86efac;
      background: #f0fdf4;
      color: #14532d;
      font-size: 13px;
      margin-bottom: 20px;
      white-space: pre-wrap;
    }
    .contact-box {
      padding: 16px;
      border-radius: 12px;
      border: 1px solid #bfdbfe;
      background: #eff6ff;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 12px;
      font-size: 13px;
    }
    .contact-box strong { color: #1e3a8a; }
    .footer {
      padding: 14px 24px;
      border-top: 1px solid #e2e8f0;
      background: #f8fafc;
      font-size: 12px;
      color: #64748b;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .page { box-shadow: none; border: none; }
      .print-btn { display: none; }
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="accent-bar"><div></div><div></div><div></div><div></div></div>
    <div class="header">
      <div>
        <div class="kicker">${escapeHtml(audienceBadge)} · ${escapeHtml(companyName)}</div>
        <h1>${escapeHtml(title)}</h1>
        <p class="subtitle">${escapeHtml(subtitle)}</p>
      </div>
      <button class="print-btn" onclick="window.print()">প্রিন্ট / PDF হিসেবে সেভ করুন</button>
    </div>

    <div class="content">
      ${
        cleanCustomNote
          ? `<div class="custom-note"><strong>বিশেষ নির্দেশনা:</strong><br />${escapeHtml(cleanCustomNote)}</div>`
          : ''
      }
      ${sectionsHtml}

      <div class="section" style="margin-bottom: 0;">
        <h2>সাবস্ক্রিপশন ও সরাসরি যোগাযোগ</h2>
        <div class="contact-box">
          <div>
            <div><strong>দায়িত্বপ্রাপ্ত ব্যক্তি:</strong> ${escapeHtml(ownerName)}</div>
            <div><strong>মোবাইল নম্বর:</strong> ${escapeHtml(ownerPhone)}</div>
            <div><strong>হোয়াটসঅ্যাপ:</strong> ${escapeHtml(whatsappNumber)}</div>
          </div>
          <div>
            <div><strong>ডেমো পোর্টাল লিংক:</strong></div>
            <div style="word-break: break-all; color: #1d4ed8;">${escapeHtml(portalUrl)}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="footer">
      <span>Transport Organization Management System — অফিশিয়াল গাইডলাইন</span>
      <span>প্রস্তুতকৃত তারিখ: ${new Date().toLocaleDateString('bn-BD')}</span>
    </div>
  </div>
</body>
</html>`;
}

function triggerHtmlFileDownload(fileName: string, htmlContent: string): void {
  const blob = new Blob(['\ufeff', htmlContent], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadAdminGuideline(demoConfig?: DemoPortalConfig, companyName = 'Transport Org'): void {
  const sectionsHtml = `
    <div class="section">
      <h2>১. অ্যাপটি কীভাবে পুরো পরিবহন পরিচালনা করে (৫টি ধাপ)</h2>
      <div class="grid">
        <div class="card">
          <h3>ধাপ ১ — মাস্টার সেটআপ</h3>
          <p>রুট ও ভাড়া, আপ/ডাউন কাউন্টার, গাড়ির সিট প্ল্যান (৪০–৫২ সিট), পরিচালক, ড্রাইভার, সুপারভাইজার ও কর্মচারীদের লগইন আইডি যুক্ত করুন।</p>
        </div>
        <div class="card">
          <h3>ধাপ ২ — ট্রিপ চার্ট ও শিডিউল</h3>
          <p>ডিজিটাল ট্রিপ চার্টে ১ ক্লিকে পুরো দিনের আপ ট্রিপ জেনারেট করুন অথবা শিডিউল মেকার থেকে আপ/ডাউন/ফিরতি ট্রিপ তৈরি করুন।</p>
        </div>
        <div class="card">
          <h3>ধাপ ৩ — লাইভ সিট ও রোড বুকিং</h3>
          <p>আপ/ডাউন কাউন্টার এবং রাস্তায় সুপারভাইজারের রোড বুকিংয়ের সাথে সাথেই ট্রিপের আসন ম্যাপ ও থার্মাল টিকিট আপডেট হয়।</p>
        </div>
        <div class="card">
          <h3>ধাপ ৪ — ফুয়েল ও হিসাব সমন্বয়</h3>
          <p>ফুয়েল লগ থেকে ডিজেল লিটার/দর ও ট্রিপ হিসাব সমন্বয় পেইজ থেকে আপ-ডাউন জমা মিলিয়ে যাচাই করুন।</p>
        </div>
        <div class="card">
          <h3>ধাপ ৫ — ৩-অংশ ওয়েবিল ও ডাটাবেইজ</h3>
          <p>খরচ ডাটা ফ্যাক্টরীর ফিক্সড খাত যুক্ত হয়ে স্বয়ংক্রিয় ১ম অংশ (আপ), ২য় অংশ (ডাউন) ও ৩য় অংশ (অফিস হিসাব) লিগ্যাল সাইজ প্রিন্ট/PDF তৈরি হয়।</p>
        </div>
      </div>
    </div>

    <div class="section">
      <h2>২. এডমিন প্যানেলের প্রতিটি বাটনের কাজ</h2>
      <table>
        <thead>
          <tr>
            <th style="width: 24%;">বাটন / মডিউল</th>
            <th style="width: 34%;">কী কাজ করে</th>
            <th>কীভাবে ব্যবহার করবেন</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>ড্যাশবোর্ড</strong></td>
            <td>আজকের মোট বিক্রি, আসন, আপ/ডাউন আয় ও সাপ্তাহিক চার্ট দেখায়।</td>
            <td>তারিখ পরিবর্তন করে যেকোনো দিনের আয়, গাড়ি ও কাউন্টারের অবস্থান দেখুন।</td>
          </tr>
          <tr>
            <td><strong>ডিজিটাল ট্রিপ চার্ট</strong></td>
            <td>প্রতিদিনের সিরিয়াল অনুযায়ী দ্রুত আপ ট্রিপ শিডিউল তৈরি করে।</td>
            <td>তারিখ বেছে গাড়ি ও সুপারভাইজার সিলেক্ট করে "শিডিউল তৈরি করুন" চাপুন।</td>
          </tr>
          <tr>
            <td><strong>শিডিউল মেকার ও দৈনিক শিডিউল</strong></td>
            <td>একক বা আপ-ডাউন ফিরতি ট্রিপ তৈরি ও সাপ্তাহিক ক্যালেন্ডারে পরিচালনা।</td>
            <td>ট্রিপ কার্ড টেনে বা এডিট করে গাড়ি ও সময় পরিবর্তন করুন এবং সরাসরি বুকিংয়ে যান।</td>
          </tr>
          <tr>
            <td><strong>খরচ ডাটা ফ্যাক্টরী</strong></td>
            <td>টোল, বেতন, চেকার, সিটি ও অন্যান্য ফিক্সড খরচের খাত ও এমাউন্ট লক করা।</td>
            <td>আপ/ডাউন ডিফল্ট টাকা সেট করে লক করুন—ওয়েবিলে অটো চলে আসবে।</td>
          </tr>
          <tr>
            <td><strong>৩-অংশ ওয়েবিল রিপোর্ট</strong></td>
            <td>বামে জমা ও ডানে খরচ আকারে আপ, ডাউন ও অফিস হিসাব তৈরি ও লিগ্যাল PDF।</td>
            <td>তারিখ ও গাড়ি নির্বাচন করে সরাসরি খরচ যোগ করুন ও প্রিন্ট/PDF নিন।</td>
          </tr>
          <tr>
            <td><strong>ডাটাবেইজ ও টাইম ম্যানেজমেন্ট</strong></td>
            <td>তারিখ/মাস/গাড়ি/পরিচালক ভিত্তিক নিট আয়, হোয়াটসঅ্যাপ রিপোর্ট ও গাড়ির টাইম লগ।</td>
            <td>ফিল্টার করে পরিচালক-ভিত্তিক রিপোর্ট দেখুন ও এক ক্লিকে হোয়াটসঅ্যাপে পাঠান।</td>
          </tr>
          <tr>
            <td><strong>ইউজার, গাড়ি, রুট ও সেটিংস</strong></td>
            <td>স্টাফ আইডি/পিন, গাড়ির সিট প্ল্যান, রুট কাউন্টার ম্যাপিং ও কোম্পানি লোগো।</td>
            <td>শুধুমাত্র সিস্টেম এডমিন পিন/পাসওয়ার্ড ও সেটিংস নিয়ন্ত্রণ করতে পারবেন।</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="section">
      <h2>৩. প্রশাসনিক রোল ও অনুমোদন সীমা</h2>
      <div class="grid">
        <div class="card">
          <h3>সিস্টেম এডমিনিস্ট্রেটর</h3>
          <ul>
            <li>সকল মডিউল, ইউজার তৈরি, পাসওয়ার্ড/পিন ও সিস্টেম সেটিংস পূর্ণ নিয়ন্ত্রণ।</li>
            <li>গাড়ি, পরিচালক, ট্রিপ ডিলিট ও লকড খরচ আনলক করার ক্ষমতা।</li>
            <li>ব্যক্তিগত সুরক্ষিত "এডমিন নোটপ্যাড ও টু-ডু লিস্ট" অ্যাক্সেস।</li>
          </ul>
        </div>
        <div class="card">
          <h3>ব্যবস্থাপনা পরিচালক (১-৩) ও ম্যানেজার</h3>
          <ul>
            <li>শিডিউল, বুকিং, ওয়েবিল, ফুয়েল ও হিসাব সমন্বয় পরিচালনা।</li>
            <li>সুপারভাইজার ও ড্রাইভার যুক্ত/এডিট/রিমুভ করতে পারবেন।</li>
            <li>ইউজার পাসওয়ার্ড/পিন, সেটিংস ও গাড়ি/ট্রিপ ডিলিট সুরক্ষিত থাকবে।</li>
          </ul>
        </div>
      </div>
    </div>
  `;

  const html = buildPrintableGuideDocument({
    title: 'এডমিনিস্ট্রেটর ও ম্যানেজমেন্ট পূর্ণাঙ্গ গাইডলাইন',
    audienceBadge: 'ADMIN GUIDE',
    subtitle: 'কীভাবে এডমিন প্যানেলের প্রতিটি বাটন কাজ করে ও পুরো পরিবহন ব্যবসা পরিচালনা করবেন',
    companyName,
    demoConfig,
    customNote: demoConfig?.customAdminGuideNote,
    sectionsHtml,
  });

  triggerHtmlFileDownload(`Admin-Guideline-${demoConfig?.demoSlug || 'transport-org'}.html`, html);
}

export function downloadEmployeeGuideline(demoConfig?: DemoPortalConfig, companyName = 'Transport Org'): void {
  const sectionsHtml = `
    <div class="section">
      <h2>১. কর্মচারী ও অপারেটরদের প্রতিদিনের কাজের সহজ নিয়ম</h2>
      <div class="grid">
        <div class="card">
          <h3>আপ ও ডাউন বুকিং কাউন্টার</h3>
          <ul>
            <li>লগইন করে <strong>"সিট বুকিং"</strong> বাটনে চাপুন ও তারিখ ও ট্রিপ বেছে নিন।</li>
            <li>বাসের সিট ম্যাপ থেকে খালি সিটে ক্লিক করলে নির্ধারিত ভাড়া অটো বসে যাবে।</li>
            <li>মালের ভাড়া (প্রয়োজনে), যাত্রীর নাম ও মোবাইল লিখে <strong>"বুকিং নিশ্চিত করুন"</strong> চাপুন।</li>
            <li>তাৎক্ষণিক থার্মাল টিকিট প্রিন্ট বা ইনভয়েস কপি বের হবে।</li>
          </ul>
        </div>
        <div class="card">
          <h3>অপারেটিং আইডি-১ (সুপারভাইজার / রোড বুকিং)</h3>
          <ul>
            <li>গাড়িতে ওঠা পথিমধ্যে যাত্রীর জন্য <strong>"রোড বুকিং"</strong> বাটন ব্যবহার করুন।</li>
            <li>নিজস্ব ট্রিপের আসন ম্যাপ ও মালের ভাড়া দেখে লাইভ এন্ট্রি দিন।</li>
            <li>ট্রিপ শেষে ওয়েবিলের রোড জমার সাথে হিসাব মিলিয়ে বুঝিয়ে দিন।</li>
          </ul>
        </div>
        <div class="card">
          <h3>অপারেটিং আইডি-২ (সমন্বয়ক ও চেকার)</h3>
          <ul>
            <li>দৈনিক ট্রিপ শিডিউল পর্যবেক্ষণ ও গাড়ি ছাড়ার সময় (Now Time) সমন্বয় করুন।</li>
            <li><strong>"টিম মেসেজ"</strong> থেকে কাউন্টার ও সুপারভাইজারদের জরুরি বার্তা দিন।</li>
            <li>চেকার হলে আসন ম্যাপের উপরে প্রকৃত কাউন্টার ও রোড যাত্রীর সংখ্যা সাবমিট করুন।</li>
          </ul>
        </div>
        <div class="card">
          <h3>ফুয়েল ম্যানেজার</h3>
          <ul>
            <li><strong>"ফুয়েল লগ"</strong> বাটনে গিয়ে গাড়ি, তারিখ, ডিজেলের লিটার ও প্রতি লিটারের দর এন্ট্রি দিন।</li>
            <li>গাড়ির মাইলেজ অনুযায়ী নির্ধারিত তেলের সাথে প্রকৃত তেলের তুলনা সাথে সাথে দেখতে পাবেন।</li>
            <li>এন্ট্রি করা তেলের খরচ ওয়েবিল ও মাসিক ডাটাবেইজে স্বয়ংক্রিয়ভাবে যুক্ত হবে।</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="section">
      <h2>২. কোন বাটন কী কাজ করে (কর্মচারী কুইক রেফারেন্স)</h2>
      <table>
        <thead>
          <tr>
            <th style="width: 24%;">বাটনের নাম</th>
            <th style="width: 34%;">কারা ব্যবহার করবেন</th>
            <th>কীভাবে কাজ করে</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>সিট বুকিং (আপ / ডাউন)</strong></td>
            <td>কাউন্টার অপারেটর, সমন্বয়ক</td>
            <td>শুধুমাত্র নির্দিষ্ট রুট ও কাউন্টার অনুযায়ী সিট নির্বাচন করে যাত্রী ও মালের টিকিট কাটা।</td>
          </tr>
          <tr>
            <td><strong>রোড বুকিং</strong></td>
            <td>সুপারভাইজার, অপারেটর, সমন্বয়ক</td>
            <td>রাস্তায় ওঠা যাত্রী ও মালের ভাড়া সরাসরি সক্রিয় রোড কাউন্টারে দ্রুত এন্ট্রি করে।</td>
          </tr>
          <tr>
            <td><strong>টিকিট প্রিন্ট</strong></td>
            <td>সকল কাউন্টার ও চেকার</td>
            <td>কাটা টিকিট খুঁজে থার্মাল প্রিন্টার বা সাধারণ প্রিন্টারে পুনরায় প্রিন্ট নেওয়া।</td>
          </tr>
          <tr>
            <td><strong>দৈনিক ট্রিপ শিডিউল</strong></td>
            <td>সকল স্টাফ</td>
            <td>আজকের কোন গাড়ি কখন ছাড়বে এবং কয়টি সিট বিক্রি হয়েছে তা দেখা ও বুকিংয়ে যাওয়া।</td>
          </tr>
          <tr>
            <td><strong>টাইম ম্যানেজমেন্ট ও টিম মেসেজ</strong></td>
            <td>অপারেটর, সুপারভাইজার, সমন্বয়ক</td>
            <td>গাড়ি ছাড়ার লাইভ সময় লগ করা ও গ্রুপ চ্যাটে জরুরি আপডেট আদান-প্রদান।</td>
          </tr>
          <tr>
            <td><strong>ফুয়েল লগ</strong></td>
            <td>ফুয়েল ম্যানেজার ও ড্রাইভার (ভিউ)</td>
            <td>প্রতি ট্রিপ বা দিনের ডিজেল লিটার, দর ও পাম্পের হিসাব এন্ট্রি ও যাচাই করা।</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;

  const html = buildPrintableGuideDocument({
    title: 'এম্প্লয়ী, কাউন্টার ও ফুয়েল ম্যানেজার ব্যবহারবিধি গাইডলাইন',
    audienceBadge: 'EMPLOYEE & STAFF GUIDE',
    subtitle: 'আপ/ডাউন কাউন্টার, অপারেটিং আইডি, সুপারভাইজার ও ফুয়েল ম্যানেজারের প্রতিদিনের কাজের নির্দেশিকা',
    companyName,
    demoConfig,
    customNote: demoConfig?.customEmployeeGuideNote,
    sectionsHtml,
  });

  triggerHtmlFileDownload(`Employee-Guideline-${demoConfig?.demoSlug || 'transport-org'}.html`, html);
}
