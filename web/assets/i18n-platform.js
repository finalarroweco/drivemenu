// Strings for platform services: tables, pickup, e-menu, POS, services
Object.assign(I18N.ar, {
  tab_tables: 'الطاولات', tab_services: 'خدماتي', tab_pos: 'نقطة البيع', tab_inventory: 'المخزون', tab_loyalty: 'الولاء',
  svc_drive_thru: 'درايف ثرو', svc_tables: 'طلبات الطاولات', svc_pickup: 'الاستلام من المحل', svc_emenu: 'المنيو الإلكتروني',
  svc_pos: 'نقطة البيع POS', svc_kds: 'شاشة المطبخ', svc_inventory: 'المخزون', svc_loyalty: 'الولاء والعملاء',
  svc_active_until: 'مفعّلة حتى {d}', svc_active: 'مفعّلة', svc_inactive: 'غير مفعّلة', svc_request: 'اطلب التفعيل',
  svc_none_title: 'ما في خدمات مفعّلة', svc_none_body: 'تواصل معنا لتفعيل الخدمات اللي تحتاجها.',
  tables_title: 'طاولات المحل', tables_hint: 'كل طاولة إلها QR خاص. الزبون يمسحه ويطلب، والطلب يوصل برقم الطاولة.',
  table_label: 'اسم أو رقم الطاولة', add_table: 'أضف طاولة', add_range: 'أضف عدة طاولات', range_from: 'من', range_to: 'إلى',
  print_tables: 'طباعة كل أكواد الطاولات', table_active: 'شغالة', table_off: 'موقفة', no_tables: 'ما في طاولات لسا',
  scan_table: 'امسح الكود واطلب من طاولتك', table_word: 'طاولة', pickup_qr: 'كود الاستلام من المحل',
  table: 'طاولة', pickup: 'استلام', counter: 'كاونتر', car: 'سيارة'
});
Object.assign(I18N.en, {
  tab_tables: 'Tables', tab_services: 'My services', tab_pos: 'POS', tab_inventory: 'Inventory', tab_loyalty: 'Loyalty',
  svc_drive_thru: 'Drive-thru', svc_tables: 'Table ordering', svc_pickup: 'Pickup', svc_emenu: 'E-menu',
  svc_pos: 'POS', svc_kds: 'Kitchen display', svc_inventory: 'Inventory', svc_loyalty: 'Loyalty',
  svc_active_until: 'Active until {d}', svc_active: 'Active', svc_inactive: 'Not active', svc_request: 'Request activation',
  svc_none_title: 'No active services', svc_none_body: 'Contact us to activate the services you need.',
  tables_title: 'Tables', tables_hint: 'Each table has its own QR. Guests scan, order, and the order arrives with the table number.',
  table_label: 'Table name or number', add_table: 'Add table', add_range: 'Add several tables', range_from: 'From', range_to: 'To',
  print_tables: 'Print all table QR codes', table_active: 'Active', table_off: 'Off', no_tables: 'No tables yet',
  scan_table: 'Scan and order from your table', table_word: 'Table', pickup_qr: 'Pickup QR',
  table: 'Table', pickup: 'Pickup', counter: 'Counter', car: 'Car'
});
window.SERVICES = ['drive_thru', 'tables', 'pickup', 'emenu', 'pos', 'kds', 'inventory', 'loyalty'];
