// ساخت فایل اکسل گزارش (نیازمند پکیج exceljs)
async function buildWorkbook(rows, month, summary) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VantaMC | Staff management';

  const ws = wb.addWorksheet(`Staff ${month}`, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: '#', key: 'index', width: 5 },
    { header: 'استف', key: 'name', width: 22 },
    { header: 'User ID', key: 'id', width: 22 },
    { header: 'رنک قبلی', key: 'from', width: 14 },
    { header: 'رنک جدید', key: 'to', width: 14 },
    { header: 'وضعیت', key: 'status', width: 12 },
    { header: 'تیکت', key: 'ticket', width: 9 },
    { header: 'مجازات', key: 'punish', width: 9 },
    { header: 'پلی‌تایم (ساعت)', key: 'playtime', width: 15 },
    { header: 'کیفیت تیکت', key: 'rate', width: 12 },
    { header: 'کمک به مدیریت استف‌ها', key: 'help', width: 22 },
    { header: 'سهم تیکت %', key: 'shareTicket', width: 12 },
    { header: 'سهم مجازات %', key: 'sharePunish', width: 13 },
    { header: 'سهم پلی‌تایم %', key: 'sharePlaytime', width: 14 },
    { header: 'رتبه تیکت', key: 'rankTicket', width: 11 },
    { header: 'رتبه مجازات', key: 'rankPunish', width: 12 },
    { header: 'رتبه پلی‌تایم', key: 'rankPlaytime', width: 13 },
    { header: 'مجموع فعالیت %', key: 'activity', width: 15 },
    { header: 'نفر اول', key: 'top', width: 9 },
  ];
  rows.forEach((r) => ws.addRow(r));

  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.alignment = { horizontal: 'center', vertical: 'middle' };
  header.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5865F2' } };
  });
  const colors = { 'ارتقا': 'FFC8F7C5', 'تنزل': 'FFF8C9C4', 'هشدار': 'FFFDE8B5', 'بدون تغییر': 'FFD6E6FA' };
  ws.eachRow((row, n) => {
    if (n === 1) return;
    row.alignment = { horizontal: 'center' };
    const st = row.getCell('status');
    if (colors[st.value]) st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors[st.value] } };
  });

  const ss = wb.addWorksheet('Summary', { views: [{ rightToLeft: true }] });
  ss.columns = [
    { header: 'مورد', key: 'k', width: 28 },
    { header: 'مقدار', key: 'v', width: 18 },
  ];
  summary.forEach(([k, v]) => ss.addRow({ k, v }));
  ss.getRow(1).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { buildWorkbook };
