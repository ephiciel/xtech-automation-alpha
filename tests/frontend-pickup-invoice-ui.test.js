"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const window = {};
const source =
    process.env.XTECH_INVOICE_TEST_SOURCE ||
    path.join(__dirname, "../frontend/js/pickup-invoice-ui.js");
vm.runInNewContext(fs.readFileSync(source, "utf8"), { window });
const ui = window.XTechPickupInvoiceUi;
const pickup = {
    id: "P-1",
    pickupID: "P-1",
    customerName: "Alice <script>",
    status: "Completed",
    completedAt: "2026-11-29T10:00:00Z",
    totalCents: 2500,
    items: [
        {
            productID: "A-1",
            productName: "Cleaner & soap",
            quantity: 2,
            unitPriceCents: 1250,
            lineTotalCents: 2500
        }
    ]
};
test("completed pickup invoices use historical recorded amounts and escape text", () => {
    assert.equal(ui.isEligible(pickup), true);
    const html = ui.invoiceHtml(pickup);
    assert.match(html, /INV-P-1/);
    assert.match(html, /PHP 25\.00/);
    assert.match(html, /PHP 12\.50/);
    assert.match(html, /Alice &lt;script&gt;/);
    assert.match(html, /Cleaner &amp; soap/);
    assert.match(html, /Print \/ Save as PDF/);
});
test("pending, approved, cancelled and inconsistent records cannot produce invoices", () => {
    for (const status of ["Pending", "Approved", "Cancelled"])
        assert.equal(ui.isEligible({ ...pickup, status }), false);
    assert.equal(ui.isEligible({ ...pickup, totalCents: null }), false);
    assert.equal(ui.isEligible({ ...pickup, totalCents: 100 }), false);
    assert.equal(ui.isEligible({ ...pickup, completedAt: null }), false);
    assert.throws(() => ui.invoiceHtml({ ...pickup, totalCents: null }));
});
test("admin invoice list excludes incomplete pickups; secretary cannot load it", async () => {
    const target = {};
    let calls = 0;
    let profile = { role: "secretary" };
    const deps = {
        $: () => target,
        api: async () => {
            calls++;
            return { pickups: [pickup, { ...pickup, pickupID: "P-2", status: "Pending" }] };
        },
        getProfile: () => profile,
        toast: assert.fail
    };
    await ui.loadAdminInvoices(deps);
    assert.equal(calls, 0);
    profile = { role: "admin" };
    await ui.loadAdminInvoices(deps);
    assert.equal(calls, 1);
    assert.match(target.innerHTML, /P-1/);
    assert.doesNotMatch(target.innerHTML, /P-2/);
});
test("invoice lookup requests fresh scoped data and rejects an unknown pickup", async () => {
    let closed = false;
    let message;
    window.open = () => ({
        document: { body: {} },
        close() {
            closed = true;
        }
    });
    const profile = { role: "customer" };
    await ui.openInvoice({
        id: "NOT-OWNED",
        api: async (url) => {
            assert.equal(url, "/api/pickups");
            return { pickups: [pickup] };
        },
        getProfile: () => profile,
        toast: (value) => {
            message = value;
        }
    });
    assert.equal(closed, true);
    assert.match(message, /unavailable/);
});
