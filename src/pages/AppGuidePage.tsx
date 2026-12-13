import React, { useState } from 'react';
import {
  BookOpen,
  Workflow,
  Users,
  MousePointerClick,
  Navigation,
  Search,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Bus,
  FileSpreadsheet,
  Armchair,
  Printer,
  CalendarPlus,
  CalendarDays,
  TableProperties,
  Scale,
  Receipt,
  Fuel,
  Database,
  MapPin,
  Layers,
  NotebookPen,
  Settings,
  LayoutGrid,
  BarChart3,
  Building2,
} from 'lucide-react';
import { toBengaliDigits } from '../utils/formatters.ts';
import type { NavTab } from '../components/Sidebar.tsx';

type GuideSectionFilter = 'all' | 'workflow' | 'roles' | 'buttons';

interface AppGuidePageProps {
  onNavigateTo?: (tab: NavTab) => void;
  onOpenRoadBooking?: () => void;
  canAccessRoadBooking?: boolean;
}

const WORKFLOW_STEPS = [
  {
    step: 1,
    title: 'মাস্টার সেটআপ (রুট, কাউন্টার, গাড়ি ও স্টাফ)',
    summary:
      'অ্যাপ ব্যবহারের শুরুতে কোম্পানির রুট, আপ/ডাউন কাউন্টার (এবং রোড বুকিং কাউন্টার), গাড়ির নাম্বার, পরিচালক, ড্রাইভার, সুপারভাইজার ও ইউজার আইডি যুক্ত করুন।',
    details: [
      'রুট ব্যবস্থাপনায় ভাড়া ও দূরত্ব ঠিক করুন।',
      'কাউন্টার ব্যবস্থাপনায় প্রতিটি কাউন্টার কোন দিকে (UP না DOWN) এবং ধরন (Master Booking না Road Booking) নির্ধারণ করুন।',
      'গাড়ি ও পরিচালক পেইজে প্রতিটি গাড়ির সিট ক্ষমতা (৪০/৪১/৪২/৪৫/৫১/৫২) ও ইঞ্জিন-কভার আসন সেট করুন।',
    ],
  },
  {
    step: 2,
    title: 'ডিজিটাল ট্রিপ চার্ট ও শিডিউল মেকার',
    summary:
      'প্রতিদিনের আপ ও ডাউন ট্রিপের সময়সূচি, গাড়ি নাম্বার ও সুপারভাইজার নির্ধারণ করে লাইভ শিডিউল তৈরি করুন।',
    details: [
      'ডিজিটাল ট্রিপ চার্টে একসাথে পুরো দিনের আপ ট্রিপ খসড়া তৈরি করে ১ ক্লিকে শিডিউল জেনারেট করা যায়।',
      'শিডিউল মেকার থেকে নির্দিষ্ট তারিখ, রুট, ছাড়ার সময়, গাড়ি ও সুপারভাইজার দিয়ে একক বা ফিরতি (UP/DOWN) ট্রিপ তৈরি করুন।',
    ],
  },
  {
    step: 3,
    title: 'সিট বুকিং, রোড বুকিং ও টিকিট প্রিন্ট',
    summary:
      'কাউন্টার অপারেটর, সমন্বয়ক বা ম্যানেজার লাইভ সিট-ম্যাপ থেকে আসন নির্বাচন করে যাত্রী ও মালের ভাড়া বুকিং সম্পন্ন করেন।',
    details: [
      'সাধারণ কাউন্টার বুকিংয়ের জন্য "আপ/ডাউন সিট বুকিং" এবং পথিমধ্যে/সুপারভাইজারের যাত্রীর জন্য "রোড বুকিং" বাটন ব্যবহার করুন।',
      'বুকিং সম্পন্ন হলে সাথে সাথে থার্মাল টিকিট প্রিন্ট বা ইনভয়েস কপি পাওয়া যায়।',
      'চেকার গাড়ি চেক করে আসন-ম্যাপের উপরে প্রকৃত কাউন্টার ও রোড যাত্রী সংখ্যা এন্ট্রি করেন।',
    ],
  },
  {
    step: 4,
    title: 'দৈনিক শিডিউল, ফুয়েল লগ ও হিসাব সমন্বয়',
    summary:
      'ট্রিপ চলাকালীন ও শেষে তেলের হিসাব এবং কাউন্টার-ভিত্তিক জমার সাথে ট্রিপের সমন্বয় করুন।',
    details: [
      'ফুয়েল ম্যানেজার বা ম্যানেজার ফুয়েল লগে ডিজেলের লিটার, দর ও মোট খরচ এন্ট্রি করেন।',
      'ট্রিপ হিসাব সমন্বয় পেইজে আপ ও ডাউন ট্রিপের কাউন্টার জমা একত্রিত করে যাচাই করা হয়।',
    ],
  },
  {
    step: 5,
    title: 'খরচ ডাটা ফ্যাক্টরী, ৩-অংশ ওয়েবিল ও ডাটাবেইজ',
    summary:
      'সবশেষে ট্রিপের আয়, সরাসরি খরচ ও গাড়ি ভাড়া মিলিয়ে চূড়ান্ত ৩-অংশ ওয়েবিল তৈরি ও লিগ্যাল সাইজ PDF/প্রিন্ট করুন।',
    details: [
      'খরচ ডাটা ফ্যাক্টরীতে ফিক্সড খরচের খাত ও এমাউন্ট লক করে রাখলে ওয়েবিলে স্বয়ংক্রিয়ভাবে চলে আসে।',
      'ওয়েবিল পেইজের ১ম অংশে আপ ট্রিপ, ২য় অংশে ডাউন ট্রিপ এবং ৩য় অংশে অফিস হিসাব (জমা-খরচ ও গাড়ি ভাড়া) সমন্বয় হয়।',
      'ডাটাবেইজ পেইজ থেকে তারিখ, রুট বা গাড়ি অনুযায়ী পুরো মাসের আয়, অফিস হিসাব ও PDF রিপোর্ট দেখা যায়।',
    ],
  },
];

const ROLE_GUIDE = [
  {
    role: 'সিস্টেম ডেভেলপার (System Developer)',
    badge: 'প্ল্যাটফর্ম',
    tasks: [
      'নতুন কোম্পানি পোর্টাল তৈরি, কোম্পানি কোড/স্লাগ, লোগো ও সাবস্ক্রিপশন মেয়াদ নিয়ন্ত্রণ।',
      'সিস্টেমের প্রধান ডাটা ব্যাকআপ, রিস্টোর ও গাইডলাইন দেখা।',
    ],
  },
  {
    role: 'সিস্টেম এডমিনিস্ট্রেটর (System Administrator)',
    badge: 'পূর্ণ নিয়ন্ত্রণ',
    tasks: [
      'কোম্পানির সকল মডিউল পরিচালনা, ইউজার/স্টাফ তৈরি, আইডি/পিন/পাসওয়ার্ড নির্ধারণ ও সিস্টেম সেটিংস নিয়ন্ত্রণ।',
      'গাড়ি ও পরিচালক ব্যবস্থাপনা, ট্রিপ ডাটা ডিলিট এবং খরচ ডাটা ফ্যাক্টরী ও ওয়েবিলের লকড খাত আনলক/পরিবর্তন।',
      'শুধুমাত্র নিজের জন্য সুরক্ষিত "এডমিন নোটপ্যাড ও টু-ডু লিস্ট" ব্যবহার।',
    ],
  },
  {
    role: 'ব্যবস্থাপনা পরিচালক-১, ২ ও ৩ (Managing Directors)',
    badge: 'অপারেশন ও স্টাফ',
    tasks: [
      'ডিজিটাল ট্রিপ চার্ট ও শিডিউল তৈরি, সিট ও রোড বুকিং, ওয়েবিল ও ফুয়েল লগ এন্ট্রি এবং হিসাব সমন্বয় পরিচালনা।',
      'সুপারভাইজার ও ড্রাইভার যুক্ত, এডিট ও রিমুভ করা। (ইউজার তৈরি, পাসওয়ার্ড/পিন পরিবর্তন, সেটিংস, গাড়ি/পরিচালক এডিট/ডিলিট এবং ট্রিপ ডিলিট বাদে সব)।',
    ],
  },
  {
    role: 'ম্যানেজার (Manager)',
    badge: 'অপারেশন ও স্টাফ',
    tasks: [
      'ডিজিটাল ট্রিপ চার্ট ও শিডিউল তৈরি, সিট ও রোড বুকিং, ওয়েবিল ও ফুয়েল লগ এন্ট্রি এবং হিসাব সমন্বয় পরিচালনা।',
      'সুপারভাইজার ও ড্রাইভার যুক্ত, এডিট ও রিমুভ করা। (ইউজার তৈরি, পাসওয়ার্ড/পিন পরিবর্তন, সেটিংস, গাড়ি/পরিচালক এডিট/ডিলিট এবং ট্রিপ ডিলিট বাদে সব)।',
    ],
  },
  {
    role: 'সমন্বয়ক (Coordinator)',
    badge: 'মাঠ ও শিডিউল',
    tasks: [
      'দৈনিক ট্রিপ শিডিউল ও চার্ট সমন্বয়, আপ/ডাউন সিট বুকিং এবং রোড বুকিং এন্ট্রি।',
      'চেকার সংখ্যা ও ট্রিপ লগ পর্যবেক্ষণ।',
    ],
  },
  {
    role: 'কাউন্টার অপারেটর (Counter / Booking Point)',
    badge: 'টিকেটিং',
    tasks: [
      'নিজ নির্ধারিত কাউন্টার থেকে যাত্রী ও মালের ভাড়া বুকিং এবং থার্মাল টিকিট প্রিন্ট।',
      '"রোড বুকিং" বাটনের মাধ্যমে প্রয়োজনে সক্রিয় রোড কাউন্টারে সুপারভাইজার/রাস্তার যাত্রী বুকিং এন্ট্রি।',
    ],
  },
  {
    role: 'সুপারভাইজার (Supervisor — রোড বুকিং পরিচালনা)',
    badge: 'রোড ও ট্রিপ',
    tasks: [
      'রাস্তায় ওঠা যাত্রী ও মালের হিসাব সরাসরি "রোড বুকিং" মোডে এন্ট্রি করা (নিজে বা কাউন্টার/অপারেটরের সহায়তায়)।',
      'ট্রিপ শেষে ওয়েবিলের জমার সাথে রোড বুকিং, মালের ভাড়া ও পথের খরচ মিলিয়ে বুঝিয়ে দেওয়া।',
    ],
  },
  {
    role: 'চেকার (Checker)',
    badge: 'যাচাই',
    tasks: [
      'সিট বুকিং পেইজে আসন-ম্যাপের উপরে কাউন্টার যাত্রী ও রোড যাত্রীর প্রকৃত সংখ্যা ইনপুট ও সাবমিট করা।',
      'টিকিট প্রিন্ট ও দৈনিক শিডিউল লগ দেখা।',
    ],
  },
  {
    role: 'ফুয়েল ম্যানেজার (Fuel Manager)',
    badge: 'জ্বালানি',
    tasks: [
      'পাম্প থেকে নেওয়া ডিজেলের লিটার, দর ও গাড়ি অনুযায়ী ফুয়েল লগ এন্ট্রি ও আপডেট।',
      'দৈনিক শিডিউল ও ডাটাবেইজ থেকে ট্রিপ তথ্য মিলিয়ে নেওয়া।',
    ],
  },
  {
    role: 'পরিচালক / এ্যাডভাইজার (Director / Advisor)',
    badge: 'রিপোর্ট দর্শক',
    tasks: [
      'দৈনিক ও মাসিক আয়, গাড়ি ও পরিচালক-ভিত্তিক হিসাব, ওয়েবিল ও ফুয়েল রিপোর্ট দেখা ও PDF/প্রিন্ট নেওয়া (ভিউ-ওনলি)।',
    ],
  },
];

const BUTTON_DIRECTORY = [
  {
    name: 'ড্যাশবোর্ড',
    icon: BarChart3,
    purpose: 'এক নজরে আজকের মোট বুকিং, আসন বিক্রি, আপ/ডাউন কালেকশন ও সাপ্তাহিক চার্ট দেখায়।',
    howTo: 'তারিখ পরিবর্তন করে যেকোনো দিনের সারসংক্ষেপ দেখুন এবং এখান থেকেই গাড়ি বা কাউন্টার-ভিত্তিক বিক্রয় পর্যালোচনা করুন।',
  },
  {
    name: 'সুইচবোর্ড',
    icon: LayoutGrid,
    purpose: 'সব পেইজে যাওয়ার জন্য বড় আইকন-ভিত্তিক দ্রুত নেভিগেশন বোর্ড।',
    howTo: 'আপনার রোলের জন্য অনুমোদিত যেকোনো কার্ডে চাপ দিলেই সরাসরি সেই ট্যাবে চলে যাবে।',
  },
  {
    name: 'সিট বুকিং (আপ / ডাউন)',
    icon: Armchair,
    purpose: 'আপ এবং ডাউন ট্রিপের লাইভ আসন ম্যাপ থেকে যাত্রী ও মালের ভাড়া বুকিং করা।',
    howTo: 'তারিখ ও ট্রিপ বেছে নিন → বাম পাশের বাস ম্যাপ থেকে আসন সিলেক্ট করুন → সিট/মালের ভাড়া ও যাত্রীর নাম/মোবাইল লিখে কনফার্ম করুন।',
  },
  {
    name: 'রোড বুকিং',
    icon: Navigation,
    purpose: 'সুপারভাইজার বা রাস্তায় ওঠা যাত্রী ও মালের ভাড়া সরাসরি রোড বুকিং কাউন্টারে এন্ট্রি করার দ্রুত বাটন।',
    howTo: 'রোড বুকিং বাটনে ক্লিক করুন → আপ বা ডাউন ট্রিপ বেছে নিন → সক্রিয় রোড কাউন্টার সিলেক্ট অবস্থায় সিট ও মালের ভাড়া লিখে সেভ করুন।',
  },
  {
    name: 'টিকিট প্রিন্ট',
    icon: Printer,
    purpose: 'বুকিং করা যেকোনো টিকিট খুঁজে বের করে থার্মাল প্রিন্টার বা সাধারণ প্রিন্টারে প্রিন্ট করা।',
    howTo: 'তারিখ, ট্রিপ বা টিকিট নম্বর দিয়ে খুঁজে "প্রিন্ট" বাটনে ক্লিক করুন।',
  },
  {
    name: 'ডিজিটাল ট্রিপ চার্ট',
    icon: TableProperties,
    purpose: 'প্রতিদিনের নির্ধারিত সিরিয়াল ও সময়সূচি টেমপ্লেট অনুযায়ী দ্রুত গাড়ি ও সুপারভাইজার বসিয়ে আপ ট্রিপ তৈরি করা।',
    howTo: 'তারিখ বেছে প্রতি সারিতে গাড়ি ও সুপারভাইজার নির্বাচন করে "শিডিউল তৈরি করুন" চাপুন।',
  },
  {
    name: 'শিডিউল মেকার',
    icon: CalendarPlus,
    purpose: 'নতুন আপ বা ডাউন ট্রিপ হাতে-কলমে তৈরি করা (সিঙ্গেল বা রাউন্ড ট্রিপ)।',
    howTo: 'তারিখ, রুট, গাড়ি, সুপারভাইজার ও ছাড়ার সময় দিয়ে সংরক্ষণ করুন।',
  },
  {
    name: 'দৈনিক ট্রিপ শিডিউল',
    icon: CalendarDays,
    purpose: 'আপ, ডাউন ও ফিরতি ট্রিপের তালিকা একত্রে বা আলাদাভাবে দেখা এবং সরাসরি বুকিংয়ে যাওয়া।',
    howTo: 'যেকোনো ট্রিপের "বুকিং" বাটনে চাপ দিলে সরাসরি ওই ট্রিপের সিট ম্যাপ খুলে যাবে।',
  },
  {
    name: 'ট্রিপ হিসাব সমন্বয়',
    icon: Scale,
    purpose: 'ট্রিপের আপ ও ডাউন কাউন্টার কালেকশন একসাথে মিলিয়ে সমন্বয় স্ট্যাটাস সংরক্ষণ করা।',
    howTo: 'তারিখ নির্বাচন করে প্রতিটি গাড়ির আপ ও ডাউন জমা যাচাই করে সমন্বয় সেভ করুন।',
  },
  {
    name: 'ওয়েবিল রিপোর্ট',
    icon: FileSpreadsheet,
    purpose: 'বামে জমা ও ডানে খরচ আকারে ১ম অংশ (আপ), ২য় অংশ (ডাউন) এবং নিচে ৩য় অংশ (অফিস হিসাব) তৈরি ও লিগ্যাল PDF প্রিন্ট।',
    howTo: 'তারিখ ও গাড়ি নির্বাচন করুন → প্রয়োজনে সরাসরি খরচ বা ৩য় অংশের খাত এন্ট্রি করুন → "প্রিন্ট" বা "PDF ডাউনলোড" চাপুন।',
  },
  {
    name: 'খরচ ডাটা ফ্যাক্টরী',
    icon: Receipt,
    purpose: 'টোল, বেতন, চেকার, সিটি/পার্কিং ইত্যাদি খরচের খাত ও এমাউন্ট তৈরি এবং লক করা।',
    howTo: 'নতুন খাত যুক্ত করে আপ/ডাউন ডিফল্ট টাকা সেট করুন এবং প্রয়োজন অনুযায়ী লক চিহ্ন দিয়ে সংরক্ষণ করুন।',
  },
  {
    name: 'ফুয়েল লগ',
    icon: Fuel,
    purpose: 'গাড়ি ও ট্রিপ অনুযায়ী জ্বালানি (ডিজেল) লিটার ও খরচের রেকর্ড রাখা।',
    howTo: 'গাড়ি, তারিখ, লিটার ও প্রতি লিটারের দর দিয়ে সেভ করলে ওয়েবিলের তেল খরচে প্রভাব পড়ে।',
  },
  {
    name: 'ডাটাবেইজ',
    icon: Database,
    purpose: 'তারিখ, মাস, রুট বা গাড়ি অনুযায়ী মোট আয়, অফিস হিসাব (গাড়ি ভাড়া - অতিরিক্ত খরচ) এবং গাড়ি/পরিচালক রিপোর্ট।',
    howTo: 'দৈনিক বা মাসিক ফিল্টার ব্যবহার করে রিপোর্ট দেখুন, হোয়াটসঅ্যাপ সারসংক্ষেপ বা PDF প্রিন্ট নিন।',
  },
  {
    name: 'রুট · কাউন্টার · গাড়ি ও পরিচালক',
    icon: Layers,
    purpose: 'রুট ভাড়া, আপ/ডাউন ও রোড কাউন্টার, বাসের সিট প্ল্যান এবং মালিক/পরিচালকের তালিকা পরিচালনা।',
    howTo: 'নতুন রুট, কাউন্টার বা গাড়ি যুক্ত করতে সংশ্লিষ্ট পেইজে গিয়ে "যোগ করুন" বাটন ব্যবহার করুন।',
  },
  {
    name: 'ইউজার, সুপারভাইজার ও ড্রাইভার',
    icon: Users,
    purpose: 'সিস্টেম এডমিন সকল স্টাফ/ইউজার তৈরি ও পাসওয়ার্ড নিয়ন্ত্রণ করেন; ব্যবস্থাপনা পরিচালক ও ম্যানেজার সুপারভাইজার ও ড্রাইভার যুক্ত, এডিট ও রিমুভ করতে পারেন।',
    howTo: 'সঠিক রোল ও কাউন্টার নির্ধারণ করে পিন/পাসওয়ার্ড দিয়ে নতুন ইউজার অথবা সরাসরি সুপারভাইজার ও ড্রাইভার তৈরি করুন।',
  },
  {
    name: 'এডমিন নোটপ্যাড ও টু-ডু (সিস্টেম এডমিন)',
    icon: NotebookPen,
    purpose: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটরের ব্যক্তিগত নোট, গুরুত্বপূর্ণ তথ্য ও দৈনিক কাজের চেকলিস্ট সংরক্ষণ।',
    howTo: 'বাম পাশে নোট লিখে ক্যাটাগরি ও পিন সেট করুন, ডান পাশে কাজের তালিকা যোগ করে সম্পন্ন হলে টিক দিন।',
  },
  {
    name: 'সিস্টেম সেটিংস ও কোম্পানি পোর্টাল',
    icon: Settings,
    purpose: 'কোম্পানির নাম, হটলাইন, পোর্টাল লোগো, ব্র্যান্ডিং ও লগইন কনফিগারেশন।',
    howTo: 'কোম্পানির তথ্য ও লোগো পরিবর্তন করে সেভ করুন—সব প্রিন্ট ও ওয়েবিলে স্বয়ংক্রিয়ভাবে আপডেট হবে।',
  },
];

export const AppGuidePage: React.FC<AppGuidePageProps> = ({
  onNavigateTo,
  onOpenRoadBooking,
  canAccessRoadBooking = false,
}) => {
  const [sectionFilter, setSectionFilter] = useState<GuideSectionFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const q = searchQuery.trim().toLowerCase();

  const filteredWorkflow = WORKFLOW_STEPS.filter(
    (s) =>
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.summary.toLowerCase().includes(q) ||
      s.details.some((d) => d.toLowerCase().includes(q))
  );

  const filteredRoles = ROLE_GUIDE.filter(
    (r) =>
      !q ||
      r.role.toLowerCase().includes(q) ||
      r.tasks.some((t) => t.toLowerCase().includes(q))
  );

  const filteredButtons = BUTTON_DIRECTORY.filter(
    (b) =>
      !q ||
      b.name.toLowerCase().includes(q) ||
      b.purpose.toLowerCase().includes(q) ||
      b.howTo.toLowerCase().includes(q)
  );

  const showRoadGuide =
    !q ||
    'রোড বুকিং সুপারভাইজার পথিমধ্যে road booking'.includes(q) ||
    q.includes('রোড') ||
    q.includes('সুপার');

  return (
    <div className="space-y-4">
      {/* Top Banner + Search + Section Tabs */}
      <div className="vms-bevel-card rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#1d4ed8] dark:text-[#00e5ff]" />
              <h2 className="text-sm sm:text-base font-extrabold text-slate-950 dark:text-white">
                অ্যাপ ব্যবহারবিধি ও পূর্ণাঙ্গ গাইডলাইন
              </h2>
            </div>
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              শিডিউল তৈরি থেকে ওয়েবিল পর্যন্ত কাজের ধাপ, রোল অনুযায়ী দায়িত্ব, প্রতিটি বাটনের কাজ ও রোড বুকিং নিয়মাবলি।
            </p>
          </div>

          <div className="relative min-w-[220px] sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="যেকোনো কাজ, রোল বা বাটন খুঁজুন..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#071124] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] dark:focus:ring-[#00e5ff]"
            />
          </div>
        </div>

        {/* Section Jump Tabs */}
        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200 dark:border-[#1c3358]">
          {(
            [
              { key: 'all', label: 'সম্পূর্ণ গাইডলাইন (৩ অংশ)' },
              { key: 'workflow', label: '১. কাজের ধাপ (শিডিউল → ওয়েবিল)' },
              { key: 'roles', label: '২. রোল অনুযায়ী কার কী কাজ' },
              { key: 'buttons', label: '৩. বাটন ও রোড বুকিং নিয়ম' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSectionFilter(tab.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                sectionFilter === tab.key
                  ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]'
                  : 'bg-[#f8fafc] dark:bg-[#071124] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#1e355e]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: WORKFLOW */}
      {(sectionFilter === 'all' || sectionFilter === 'workflow') && (
        <section className="vms-bevel-card rounded-2xl p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-[#1c3358]">
            <Workflow className="w-4 h-4 text-[#dc2626] dark:text-[#ff4d6d]" />
            <h3 className="text-sm font-extrabold text-[#dc2626] dark:text-[#ff4d6d]">
              প্রথম অংশ: অ্যাপের মূল কাজ — শিডিউল তৈরি থেকে ওয়েবিল পর্যন্ত ধাপসমূহ
            </h3>
          </div>

          {filteredWorkflow.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              এই সার্চে কাজের ধাপ পাওয়া যায়নি।
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredWorkflow.map((item) => (
                <div
                  key={item.step}
                  className="p-3 rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#071124] space-y-1.5"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-[#1d4ed8] text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                      {toBengaliDigits(item.step)}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <h4 className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white">
                        {item.title}
                      </h4>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {item.summary}
                      </p>
                      <ul className="space-y-1 pt-1">
                        {item.details.map((d, idx) => (
                          <li
                            key={idx}
                            className="text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#15803d] dark:text-[#22ff66] shrink-0 mt-0.5" />
                            <span>{d}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: ROLES */}
      {(sectionFilter === 'all' || sectionFilter === 'roles') && (
        <section className="vms-bevel-card rounded-2xl p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-[#1c3358]">
            <ShieldCheck className="w-4 h-4 text-[#15803d] dark:text-[#22ff66]" />
            <h3 className="text-sm font-extrabold text-[#15803d] dark:text-[#22ff66]">
              দ্বিতীয় অংশ: অ্যাপে রোল অনুযায়ী কার কী কাজ
            </h3>
          </div>

          {filteredRoles.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              এই সার্চে কোনো রোল পাওয়া যায়নি।
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredRoles.map((r) => (
                <div
                  key={r.role}
                  className="p-3 rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#071124] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs sm:text-[13px] font-extrabold text-slate-950 dark:text-white">
                      {r.role}
                    </h4>
                    <span className="px-2 py-0.5 rounded border border-[#bfdbfe] dark:border-[#00e5ff]/40 bg-[#eff6ff] dark:bg-[#00e5ff]/10 text-[#1d4ed8] dark:text-[#5ceeff] text-[10px] font-bold shrink-0">
                      {r.badge}
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {r.tasks.map((task, idx) => (
                      <li
                        key={idx}
                        className="text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-1.5 leading-relaxed"
                      >
                        <ArrowRight className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0 mt-0.5" />
                        <span>{task}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: BUTTONS + ROAD BOOKING GUIDE */}
      {(sectionFilter === 'all' || sectionFilter === 'buttons') && (
        <section className="vms-bevel-card rounded-2xl p-3.5 sm:p-4 space-y-3.5">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-[#1c3358]">
            <MousePointerClick className="w-4 h-4 text-[#1d4ed8] dark:text-[#5ceeff]" />
            <h3 className="text-sm font-extrabold text-[#1d4ed8] dark:text-[#5ceeff]">
              তৃতীয় অংশ: কোন বাটন কী কাজের জন্য ও কীভাবে কাজ করতে হয়
            </h3>
          </div>

          {/* Dedicated Supervisor Road Booking Guide */}
          {showRoadGuide && (
            <div className="p-3.5 rounded-xl border-2 border-[#15803d]/45 dark:border-[#22ff66]/45 bg-emerald-50/60 dark:bg-[#081a24] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Navigation className="w-4 h-4 text-[#15803d] dark:text-[#22ff66]" />
                  <h4 className="text-xs sm:text-sm font-extrabold text-[#15803d] dark:text-[#22ff66]">
                    বিশেষ নির্দেশিকা: সুপারভাইজার ও পথিমধ্যে "রোড বুকিং" করার নিয়ম
                  </h4>
                </div>
                {canAccessRoadBooking && (onOpenRoadBooking || onNavigateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenRoadBooking) onOpenRoadBooking();
                      else onNavigateTo?.('road_booking');
                    }}
                    className="px-3 py-1 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Navigation className="w-3 h-3" />
                    <span>এখনই রোড বুকিং খুলুন</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-700 dark:text-slate-200">
                <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-[#1e355e] bg-white dark:bg-[#071124]">
                  <div className="font-extrabold text-slate-900 dark:text-white mb-0.5">
                    ১. রোড কাউন্টার সেটআপ
                  </div>
                  <p>
                    ম্যানেজার প্রথমে <strong>কাউন্টার ব্যবস্থাপনা</strong> পেইজ থেকে আপ ও ডাউন ট্রিপের জন্য{' '}
                    <strong>Road Booking</strong> ধরনের কাউন্টার চালু করে রাখবেন।
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-[#1e355e] bg-white dark:bg-[#071124]">
                  <div className="font-extrabold text-slate-900 dark:text-white mb-0.5">
                    ২. রোড বুকিং বাটনে এন্ট্রি
                  </div>
                  <p>
                    সাইডবার বা সুইচবোর্ড থেকে <strong>"রোড বুকিং"</strong> চাপলে রোড কাউন্টার স্বয়ংক্রিয়ভাবে সিলেক্ট হয়—সেখানে আসন ও মালের ভাড়া বুকিং করুন।
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-[#1e355e] bg-white dark:bg-[#071124]">
                  <div className="font-extrabold text-slate-900 dark:text-white mb-0.5">
                    ৩. ওয়েবিলে অটো হিসাব
                  </div>
                  <p>
                    রোড বুকিংয়ে এন্ট্রিকৃত সিট সংখ্যা ও টাকা ওয়েবিলের <strong>"রোড"</strong> এবং মালের টাকা{' '}
                    <strong>"মাল বুকিং"</strong> ঘরে সরাসরি যোগ হয়ে যায়।
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Button Reference Directory */}
          {filteredButtons.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              এই সার্চে কোনো বাটন পাওয়া যায়নি।
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredButtons.map((btn) => {
                const Icon = btn.icon;
                return (
                  <div
                    key={btn.name}
                    className="p-3 rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#071124] flex items-start gap-2.5"
                  >
                    <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-[#1e355e] bg-[#f8fafc] dark:bg-[#0b162c] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4 text-[#1d4ed8] dark:text-[#5ceeff]" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <h4 className="text-xs sm:text-[13px] font-extrabold text-slate-950 dark:text-white">
                        {btn.name}
                      </h4>
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 leading-relaxed">
                        {btn.purpose}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        <span className="font-bold text-[#15803d] dark:text-[#22ff66]">ব্যবহার পদ্ধতি: </span>
                        {btn.howTo}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
