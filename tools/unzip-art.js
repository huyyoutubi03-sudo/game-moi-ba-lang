// Giai nen art map (map53.zip / map37.zip) vao public/map53, public/map37 neu chua co.
// Chay tu dong sau `npm install` (postinstall) de Render giai nen khi deploy.
// Idempotent: thu muc dich da co file thi bo qua (khong ghi de art dang dung).
'use strict';
var fs = require('fs');
var path = require('path');
var AdmZip = require('adm-zip');

var ROOT = path.join(__dirname, '..', 'public');
var JOBS = [
  { zip: 'map53.zip', dir: 'map53' },
  { zip: 'map37.zip', dir: 'map37' }
];

JOBS.forEach(function (job) {
  var zipPath = path.join(ROOT, job.zip);
  var dirPath = path.join(ROOT, job.dir);
  var existing = 0;
  try { existing = fs.readdirSync(dirPath).length; } catch (e) { existing = 0; }
  if (existing > 0) {
    console.log('[art] ' + job.dir + ' da co ' + existing + ' muc, bo qua');
    return;
  }
  if (!fs.existsSync(zipPath)) {
    console.log('[art] khong thay ' + job.zip + ', bo qua');
    return;
  }
  new AdmZip(zipPath).extractAllTo(dirPath, true);
  console.log('[art] da giai nen ' + job.zip + ' -> ' + job.dir + '/');
});
