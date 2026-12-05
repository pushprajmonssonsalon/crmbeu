const puppeteer = require('D:/Work/saloncartappbackend/node_modules/puppeteer');
const path = require('path');
const billReports = process.argv.includes('--bill-reports');
const previewUrl = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:3000';
const staff = { _id: 'staff-demo', name: 'Demo stylist', isActive: true };
const product = { itemId: 7, name: 'Professional colour cream', brand: 'Salon range', type: 'Professional', unit: 'ml', totalSize: 500, stockQuantity: 1 };
const service = { uniqueCode: 'colour', name: 'Hair colour', miniSubcategory: 'Hair colour', category: 'Hair', subCategory: 'Colour', gender: 'M', price: 500, quantity: 1, staffId: staff._id, staffName: staff.name };
const user = { _id: 'client-demo', name: 'Demo client', phoneNumber: '9999999999', gender: 'male', activeMembership: [] };
const appointment = { _id: 'appointment-demo', customer: user, appointmentType: 'crm', status: billReports ? 3 : 1, services: [{ ...service, productConsumption: [{ itemId: 7, name: product.name, unit: 'ml', sizeUsed: 30 }] }], products: [], productUsed: [{ itemId: 7, name: product.name, unit: 'ml', sizeUsed: 30 }], appointmentDate: '2026-12-05T12:00:00.000Z', paymentMethod: [{ name: 'Cash', amount: 500 }], membershipCreditUsed: 0, total: 500, serviceTotal: 500, productTotal: 0 };
const salon = { _id: 'salon-demo', name: 'Demo salon', address: 'Demo address', services: [service], products: [product], allowPastAppointments: false };

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width: 1440, height: 1000 });
    await page.setRequestInterception(true);
    page.on('request', async (request) => {
      const url = new URL(request.url());
      const route = url.pathname;
      if (request.isNavigationRequest() || route.startsWith('/static/') || route.startsWith('/sockjs') || route === '/manifest.json' || route === '/favicon.ico' || route.endsWith('.json') || route.endsWith('.png') || route.endsWith('.svg') || route.endsWith('.webp') || route.endsWith('.js') || route.endsWith('.css')) {
        if (['localhost', '127.0.0.1'].includes(url.hostname)) return request.continue();
      }
      let data = {};
      if (route.includes('getParlorDetail')) data = salon;
      else if (route.includes('getStaff')) data = [staff];
      else if (route.includes('getSalonProducts')) data = { products: [{ products: product }], totalPages: 1 };
      else if (route.includes('getAllProducts') || route.includes('getOutOfStockProducts')) data = { products: [], total: 0 };
      else if (route.includes('getInventorySnap')) data = { openingBal: [{ itemId: 7, stockQuantity: 1 }], usedBal: [], receivedBal: [] };
      else if (route.includes('salonDailyReport')) data = { appointmentStatus: [], serviceCategoryWiseRevenue: [], staffCategoryWiseRevenue: [], advanceUsed: [], advanceRevenue: [], membershipSale: [], productRevenueDistribution: [], membershipCreditUsed: [], paymentMethodReport: [] };
      else if (route.includes('getSingleAppointmentDetails')) data = appointment;
      else if (route.includes('getAppointments')) data = [appointment];
      else if (route.includes('searchUser')) data = [user];
      else if (route.includes('getActiveMembershipOfUser')) data = [{ activeMembership: [] }];
      if (route.includes('getRoyaltyStatus')) return request.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ royaltyDue: false, royaltyOverdue: false, breakdown: [] }) });
      if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      return request.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ data }) });
    });
    await page.evaluateOnNewDocument(() => {
      localStorage.clear();
      localStorage.setItem('token', 'demo.' + btoa(JSON.stringify({ role: 'owner' })) + '.demo');
      localStorage.setItem('userType', 'salon');
      localStorage.setItem('gstApplied', 'false');
    });
    await page.goto(previewUrl + '/', { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.innerText.includes('Search') || document.querySelector('input[placeholder="Search by phone or name"]'));
    if (billReports) {
      await page.goto(previewUrl + '/?tab=1', { waitUntil: 'networkidle2' });
      await page.waitForSelector('[aria-label="Edit bill"]');
      await page.click('[aria-label="Edit bill"]');
      await page.waitForSelector('[aria-label="Products consumed for Hair colour"]');
      const consumed = await page.$eval('[aria-label="Products consumed for Hair colour"]', (node) => ({ text: node.textContent, editableControls: node.querySelectorAll('input,select').length }));
      await page.screenshot({ path: path.join(__dirname, 'edit-bill-consumption-desktop.png'), fullPage: true });
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      await page.screenshot({ path: path.join(__dirname, 'edit-bill-consumption-mobile.png'), fullPage: true });
      await page.setViewport({ width: 1440, height: 1000 });
      await page.goto(previewUrl + '/reports?tab=1', { waitUntil: 'networkidle2' });
      await page.waitForFunction(() => [...document.querySelectorAll('h2')].some((node) => node.textContent.trim() === 'Inventory Report'));
      const reportTabs = await page.evaluate(() => [...document.querySelectorAll('button')].map((node) => node.textContent.trim()).filter((text) => ['Report','Inventory Report','Employee Report','Invoice Wise Report','Category Wise Report','Revenue','Weekly Report','Employee Overview'].includes(text)));
      await page.screenshot({ path: path.join(__dirname, 'reports-inventory-tab.png'), fullPage: true });
      await page.goto(previewUrl + '/inventory', { waitUntil: 'networkidle2' });
      const inventoryReportButton = await page.evaluate(() => [...document.querySelectorAll('button')].some((node) => node.textContent.trim() === 'Inventory Report'));
      console.log(JSON.stringify({ consumed, reportTabs, inventoryReportButton, runtimeErrors: errors, liveApiRequests: 0 }));
      if (errors.length || consumed.editableControls || !consumed.text.includes('30 ml') || reportTabs[0] !== 'Report' || reportTabs[1] !== 'Inventory Report' || inventoryReportButton) process.exitCode = 1;
      return;
    }
    // Check the routed edit page, using only intercepted demo data.
    await page.goto(previewUrl + '/viewAppoinment/appointment-demo', { waitUntil: 'networkidle2' });
    await page.waitForSelector('[aria-label="Quantity of Professional colour cream for Hair colour"]');
    await page.screenshot({ path: path.join(__dirname, 'new-edit-desktop.png'), fullPage: true });
    const desktop = await page.evaluate(() => ({ width: innerWidth, contentWidth: document.documentElement.scrollWidth, consumptionControls: document.querySelectorAll('[aria-label^="Products consumed for"]').length, savedQuantity: document.querySelector('[aria-label^="Quantity of Professional"]').value,
      removeAboveConsumption: document.querySelector('[aria-label="Remove Hair colour"]').getBoundingClientRect().top < document.querySelector('[aria-label^="Products consumed for"]').getBoundingClientRect().top }));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.screenshot({ path: path.join(__dirname, 'new-edit-mobile.png'), fullPage: true });
    const mobile = await page.evaluate(() => ({ width: innerWidth, contentWidth: document.documentElement.scrollWidth }));
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(previewUrl + '/', { waitUntil: 'networkidle2' });
    await page.type('input[placeholder="Search by phone or name"]', '9999');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.includes('Demo client')));
    await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent.includes('Demo client')).click());
    await page.evaluate((id) => {
      const select = [...document.querySelectorAll('select')].find((node) => [...node.options].some((option) => option.value === id));
      select.value = id; select.dispatchEvent(new Event('change', { bubbles: true }));
      const checkbox = [...document.querySelectorAll('label')].find((node) => node.textContent.includes('Hair colour'))?.querySelector('input[type="checkbox"]');
      checkbox?.click();
    }, staff._id);
    await page.waitForSelector('[aria-label="Products consumed for Hair colour"]');
    await page.waitForFunction(() => [...document.querySelectorAll('[id*="-option-"]')].some((option) => option.textContent.includes('Professional colour cream')));
    await page.evaluate(() => [...document.querySelectorAll('[id*="-option-"]')].find((option) => option.textContent.includes('Professional colour cream')).click());
    await page.select('[aria-label="Quantity of Professional colour cream for Hair colour"]', '30');
    await page.screenshot({ path: path.join(__dirname, 'new-booking-desktop.png'), fullPage: true });
    const bookingDesktop = await page.evaluate(() => ({ width: innerWidth, contentWidth: document.documentElement.scrollWidth, selectedQuantity: document.querySelector('[aria-label^="Quantity of Professional"]').value }));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.screenshot({ path: path.join(__dirname, 'new-booking-mobile.png'), fullPage: true });
    const bookingMobile = await page.evaluate(() => ({ width: innerWidth, contentWidth: document.documentElement.scrollWidth }));
    console.log(JSON.stringify({ desktop, mobile, bookingDesktop, bookingMobile, runtimeErrors: errors, liveApiRequests: 0 }));
    if (errors.length) process.exitCode = 1;
    if ([desktop, mobile, bookingDesktop, bookingMobile].some((screen) => screen.contentWidth > screen.width) || !desktop.removeAboveConsumption) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
