"use strict";
(function registerPickupInvoiceUi(global) {
    const validCents = (value) => Number.isSafeInteger(value) && value >= 0;
    const escape = (value) =>
        String(value ?? "").replace(/[&<>"']/g, (character) => {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[
                character
            ];
        });
    const money = (cents) =>
        validCents(cents)
            ? "PHP " +
              (cents / 100).toLocaleString("en-PH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
              })
            : "Not recorded";
    const date = (value) => new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila" });

    function isEligible(pickup) {
        if (
            pickup?.status !== "Completed" ||
            !pickup.pickupID ||
            !pickup.completedAt ||
            !Number.isFinite(Date.parse(pickup.completedAt)) ||
            !validCents(pickup.totalCents) ||
            !Array.isArray(pickup.items) ||
            !pickup.items.length
        )
            return false;
        let total = 0;
        for (const item of pickup.items) {
            if (
                !item ||
                !Number.isSafeInteger(item.quantity) ||
                item.quantity <= 0 ||
                !validCents(item.unitPriceCents) ||
                !validCents(item.lineTotalCents) ||
                item.quantity * item.unitPriceCents !== item.lineTotalCents
            )
                return false;
            total += item.lineTotalCents;
            if (!validCents(total)) return false;
        }
        return total === pickup.totalCents;
    }

    function invoiceButton(pickup) {
        return isEligible(pickup)
            ? `<button type="button" class="small-btn secondary" data-pickup-invoice="${escape(pickup.id || pickup.pickupID)}">View Invoice</button>`
            : "Invoice unavailable (incomplete record)";
    }

    function invoiceHtml(pickup) {
        if (!isEligible(pickup)) throw new Error("Invoice is unavailable for this pickup.");
        const reference = "INV-" + pickup.pickupID;
        const rows = pickup.items
            .map(
                (item) =>
                    `<tr><td>${escape(item.productName || item.productID)}</td><td>${escape(item.productID)}</td><td>${item.quantity}</td><td>${money(item.unitPriceCents)}</td><td>${money(item.lineTotalCents)}</td></tr>`
            )
            .join("");
        return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${escape(reference)} - XTECH Automation</title>
<style>
@page { size: A4 portrait; margin: 15mm; }
body { font: 14px/1.5 Arial, sans-serif; color: #182234; max-width: 800px; margin: 32px auto; padding: 0 20px; }
header { border-bottom: 2px solid #2563eb; padding-bottom: 12px; }
h1 { margin: 0; font-size: 24px; } h2 { margin-top: 24px; }
table { border-collapse: collapse; width: 100%; margin-top: 24px; }
th, td { border: 1px solid #ccd4de; padding: 9px; text-align: left; overflow-wrap: anywhere; }
th { background: #eef2f7; } tr { break-inside: avoid; }
thead { display: table-header-group; }
.total { text-align: right; font-size: 18px; font-weight: bold; }
.note { color: #526070; font-size: 12px; }
button { padding: 9px 14px; cursor: pointer; }
@media print { body { margin: 0; padding: 0; } button { display: none; } }
</style></head><body>
<header><h1>AGB XTECH Industrial Sales</h1><div>XTECH Automation</div></header>
<h2>Pickup Invoice</h2>
<p><strong>Invoice reference:</strong> ${escape(reference)}<br>
<strong>Pickup reference:</strong> ${escape(pickup.pickupID)}<br>
<strong>Customer:</strong> ${escape(pickup.customerName || "Walk-in / No registered customer")}<br>
<strong>Completed:</strong> ${escape(date(pickup.completedAt))}<br>
<strong>Status:</strong> Completed</p>
<table><thead><tr><th>Product</th><th>Product ID</th><th>Quantity</th><th>Unit price</th><th>Line total</th></tr></thead>
<tbody>${rows}</tbody></table>
<p class="total">Total: ${money(pickup.totalCents)}</p>
<p class="note">System-generated pickup transaction record. Not a BIR-registered invoice or proof of payment.</p>
<button type="button" id="printInvoice">Print / Save as PDF</button>
</body></html>`;
    }

    async function openInvoice({ id, api, getProfile, toast }) {
        const profile = getProfile();
        if (!["admin", "customer"].includes(profile?.role)) return;
        const popup = global.open("", "_blank");
        if (!popup) {
            toast("Allow popups to view the invoice.");
            return;
        }
        try {
            popup.opener = null;
            popup.document.body.textContent = "Loading invoice...";
            // The existing authenticated route limits customer reads to their own UID.
            const data = await api("/api/pickups");
            if (getProfile() !== profile) throw new Error("Your session has changed.");
            const pickup = (data.pickups || []).find(
                (record) => String(record.id || record.pickupID) === id
            );
            const html = invoiceHtml(pickup);
            if (popup.closed) return;
            popup.document.open();
            popup.document.write(html);
            popup.document.close();
            popup.document
                .getElementById("printInvoice")
                .addEventListener("click", () => popup.print());
        } catch (error) {
            popup.close();
            toast(error.message || "Could not open invoice.");
        }
    }

    async function loadAdminInvoices({ $, api, getProfile, toast }) {
        const target = $("pickupInvoiceRows");
        if (!target) return;
        target.innerHTML = "";
        const profile = getProfile();
        if (profile?.role !== "admin") return;
        try {
            const data = await api("/api/pickups");
            if (getProfile() !== profile) return;
            const pickups = (data.pickups || []).filter((pickup) => pickup.status === "Completed");
            target.innerHTML = pickups.length
                ? pickups
                      .map(
                          (pickup) =>
                              `<tr><td>${escape(pickup.completedAt ? date(pickup.completedAt) : "—")}</td><td>${escape(pickup.pickupID)}</td><td>${escape(pickup.customerName || "Walk-in")}</td><td>${money(pickup.totalCents)}</td><td>${invoiceButton(pickup)}</td></tr>`
                      )
                      .join("")
                : '<tr><td colspan="5">No completed pickups.</td></tr>';
        } catch (error) {
            if (getProfile() !== profile) return;
            target.textContent = "Could not load completed pickup invoices.";
            toast(error.message);
        }
    }
    global.XTechPickupInvoiceUi = Object.freeze({
        isEligible,
        invoiceButton,
        invoiceHtml,
        openInvoice,
        loadAdminInvoices
    });
})(typeof window !== "undefined" ? window : globalThis);
