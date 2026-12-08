import QRCode from 'qrcode';

export async function generateTableQRCodes(restaurant, baseUrl) {
  const count = Math.max(1, Math.min(50, Number(restaurant.table_count) || 6));
  const tables = [];
  for (let i = 1; i <= count; i++) {
    const orderUrl = `${baseUrl}/r/${restaurant.slug}?table=${i}`;
    const subdomainUrl = `https://${restaurant.subdomain}?table=${i}`;
    const dataUrl = await QRCode.toDataURL(orderUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });
    tables.push({
      tableNumber: i,
      orderUrl,
      subdomainUrl,
      qrDataUrl: dataUrl
    });
  }
  return tables;
}
