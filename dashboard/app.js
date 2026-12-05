
const API = "/api/dashboard";
const $ = (id) => document.getElementById(id);

const tabInfo = {
  overview: {
    title: "Dashboard overview",
    subtitle: "Monitor your restaurant's voice activity."
  },
  calls: {
    title: "Call Logs",
    subtitle: "Review calls handled by your AI voice receptionist."
  },
  reservations: {
    title: "Reservations",
    subtitle: "View customer bookings and their current status."
  },
  customers: {
    title: "Customers",
    subtitle: "Customer information from calls and reservations."
  }
};

let activeTab = "overview";

function showError(message) {
  const box = $("errorMessage");
  box.textContent = message;
  box.classList.remove("hidden");
}

function clearError() {
  $("errorMessage").classList.add("hidden");
}

function safe(value) {
  return String(value ?? "—").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function formatDate(value) {
  if (!value) return "—";

  const date = String(value).slice(0, 10);
  const [year, month, day] = date.split("-");

  return `${month}/${day}/${year}`;
}

function formatTime(value) {
  if (!value) return "—";

  return String(value).slice(0, 8);
}
function dateTime(value) {
  if (!value) return "—";

  const normalized = typeof value === "string"
    ? value.replace(" ", "T")
    : value;

  const date = new Date(normalized);

  return Number.isNaN(date.getTime())
    ? safe(value)
    : date.toLocaleString();
}
function statusBadge(value) {
  const status = String(value || "unknown").toLowerCase();

  return `
    <span class="status ${safe(status)}">
      ${safe(status.replaceAll("-", " "))}
    </span>
  `;
}

async function getJson(path) {
  const response = await fetch(`${API}${path}`, {
    headers: {
      Accept: "application/json"
    }
  });

  let body;

  try {
    body = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok) {
    throw new Error(body.error || `Request failed: ${response.status}`);
  }

  return body;
}

/* OVERVIEW: LOAD ONLY FOUR CARDS */

async function loadOverview() {
  const data = await getJson("/overview");

  $("totalCalls").textContent =
    Number(data.calls?.total ?? 0).toLocaleString();

  $("totalReservations").textContent =
    Number(data.reservations?.total ?? 0).toLocaleString();

  $("confirmedReservations").textContent =
    Number(data.reservations?.confirmed ?? 0).toLocaleString();

  $("cancelledReservations").textContent =
    Number(data.reservations?.cancelled ?? 0).toLocaleString();
}

/* CALL LOGS */

async function loadCalls() {
  $("callsBody").innerHTML =
    '<tr><td colspan="5" class="empty">Loading call logs…</td></tr>';

  const result = await getJson("/calls?limit=100");
  const calls = Array.isArray(result.data) ? result.data : [];

  $("callsCount").textContent = `${calls.length} RECORDS`;

  $("callsBody").innerHTML = calls.length
    ? calls.map((call) => `
      <tr>
        <td>${safe(call.caller_phone || "Unknown caller")}</td>
        <td>${statusBadge(call.call_status)}</td>
        <td>${Number(call.duration_seconds || 0)} sec</td>
        <td>${dateTime(call.started_at)}</td>
        <td title="${safe(call.summary)}">
          ${safe(call.summary || "No summary available")}
        </td>
      </tr>
    `).join("")
    : '<tr><td colspan="5" class="empty">No call records found.</td></tr>';
}

/* RESERVATIONS */

async function loadReservations() {
  $("reservationsBody").innerHTML =
    '<tr><td colspan="5" class="empty">Loading reservations…</td></tr>';

  const status = $("reservationFilter").value;

  const result = await getJson(
    `/reservations?limit=100${status ? `&status=${encodeURIComponent(status)}` : ""}`
  );

  const reservations = Array.isArray(result.data)
    ? result.data
    : [];

  $("reservationsBody").innerHTML = reservations.length
    ? reservations.map((item) => `
      <tr>
        <td>${safe(item.customer_name)}</td>
        <td>${safe(item.customer_phone)}</td>
        <td>${formatDate(item.reservation_date)} ${formatTime(item.reservation_time)}</td>
        <td>${safe(item.guest_count)}</td>
        <td>${statusBadge(item.status)}</td>
      </tr>
    `).join("")
    : '<tr><td colspan="5" class="empty">No reservation records found.</td></tr>';
}

/* CUSTOMERS */

async function loadCustomers() {
  $("customersBody").innerHTML =
    '<tr><td colspan="5" class="empty">Loading customers…</td></tr>';

  const result = await getJson("/customers");

  const customers = Array.isArray(result.data)
    ? result.data
    : [];

  $("customersCount").textContent = `${customers.length} CUSTOMERS`;

  $("customersBody").innerHTML = customers.length
    ? customers.map((customer) => `
      <tr>
        <td>${safe(customer.customer_name || "Name not available")}</td>
        <td>${safe(customer.phone)}</td>
        <td>${Number(customer.total_calls || 0)}</td>
        <td>${Number(customer.total_reservations || 0)}</td>
        <td>${dateTime(customer.last_activity)}</td>
      </tr>
    `).join("")
    : '<tr><td colspan="5" class="empty">No customer phone numbers found.</td></tr>';
}

/* LOAD ONLY THE SELECTED TAB */

async function loadTabData(tab) {
  clearError();

  try {
    if (tab === "overview") {
      await loadOverview();
    }

    if (tab === "calls") {
      await loadCalls();
    }

    if (tab === "reservations") {
      await loadReservations();
    }

    if (tab === "customers") {
      await loadCustomers();
    }

  } catch (error) {
    showError(error.message);
  }
}

/* SIDEBAR NAVIGATION */

document.querySelectorAll(".nav-item").forEach((button) => {

  button.addEventListener("click", () => {

    const tab = button.dataset.tab;

    if (!tabInfo[tab]) return;

    activeTab = tab;

    document.querySelectorAll(".nav-item").forEach((item) => {
      item.classList.toggle("active", item === button);
    });

    document.querySelectorAll(".tab-panel").forEach((panel) => {

      const selected = panel.id === `tab-${tab}`;

      panel.classList.toggle("active", selected);
      panel.hidden = !selected;

    });

    $("pageTitle").textContent = tabInfo[tab].title;
    $("pageSubtitle").textContent = tabInfo[tab].subtitle;

    loadTabData(tab);
  });

});

/* REFRESH CURRENT TAB */

$("refreshBtn").addEventListener("click", () => {
  loadTabData(activeTab);
});

/* RESERVATION STATUS FILTER */

$("reservationFilter").addEventListener("change", () => {

  if (activeTab === "reservations") {
    loadReservations();
  }

});

/* INITIAL LOAD: OVERVIEW ONLY */

loadTabData("overview");
