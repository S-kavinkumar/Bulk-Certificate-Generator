
const API_BASE_URL = "http://127.0.0.1:8000";

let jobs = [];

const form = document.getElementById("certificateForm");
const templateInput = document.getElementById("templateFile");
const csvInput = document.getElementById("csvFile");
const message = document.getElementById("message");
const generateButton = document.getElementById("generateButton");

templateInput.addEventListener("change", () => {

    const file = templateInput.files[0];

    document.getElementById("templateName").textContent =
        file ? file.name : "Upload Certificate Template";

});


csvInput.addEventListener("change", () => {

    const file = csvInput.files[0];

    document.getElementById("csvName").textContent =
        file ? file.name : "Upload Recipient CSV";

});


form.addEventListener("submit", async (event) => {

    event.preventDefault();

    message.textContent = "";
    message.className = "";

    const eventName = document
        .getElementById("eventName")
        .value.trim();

    const csv = csvInput.files[0];

    if (!eventName) {
        showMessage("Please enter an event name.");
        return;
    }

    if (!csv) {
        showMessage("Please upload a CSV file.");
        return;
    }

    if (!csv.name.toLowerCase().endsWith(".csv")) {
        showMessage("Please upload a valid CSV file.");
        return;
    }

    generateButton.disabled = true;
    generateButton.textContent = "Submitting...";

    try {

        const recipients = await parseCSV(csv);

        if (recipients.length === 0) {
            throw new Error("The CSV contains no recipient records.");
        }

        if (recipients.length > 100) {
            throw new Error(
                "Maximum 100 recipients are allowed per job."
            );
        }

        const requestData = {
            event_name: eventName,
            recipients: recipients
        };

        const response = await fetch(
            `${API_BASE_URL}/api/jobs/`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/json"
                },
                body: JSON.stringify(requestData)
            }
        );

        const result = await response.json();

        if (!response.ok) {

            const errorMessage = Array.isArray(result.detail)
                ? result.detail.map(error => error.msg).join(", ")
                : result.detail || "Job creation failed.";

            throw new Error(errorMessage);

        }

        const job = {

            job_id: result.job_id,
            event_name: eventName,
            created_at: new Date().toLocaleString(),
            total: result.total,
            completed: 0,
            failed: 0,
            remaining: result.total,
            status: result.status,
            certificates: []

        };

        jobs.unshift(job);

        renderJobs();
        updateStatistics();

        showMessage(
            `Job #${result.job_id} submitted successfully.`,
            true
        );

        // Reset form
        form.reset();
        resetFileNames();

        // Start tracking job progress
        trackJobProgress(job);

    } catch (error) {

        showMessage(error.message);

    } finally {

        generateButton.disabled = false;
        generateButton.textContent = "Generate Certificates →";

    }

});


async function parseCSV(file) {

    const text = await file.text();

    const rows = [];
    let row = [];
    let field = "";
    let insideQuotes = false;

    for (let i = 0; i < text.length; i++) {

        const char = text[i];
        const nextChar = text[i + 1];

        if (char === '"') {

            if (insideQuotes && nextChar === '"') {

                field += '"';
                i++;

            } else {

                insideQuotes = !insideQuotes;

            }

        } else if (char === "," && !insideQuotes) {

            row.push(field.trim());
            field = "";

        } else if (
            (char === "\n" || char === "\r") &&
            !insideQuotes
        ) {

            if (char === "\r" && nextChar === "\n") {
                i++;
            }

            row.push(field.trim());

            if (row.some(value => value !== "")) {
                rows.push(row);
            }

            row = [];
            field = "";

        } else {

            field += char;

        }

    }

    row.push(field.trim());

    if (row.some(value => value !== "")) {
        rows.push(row);
    }

    if (insideQuotes) {
        throw new Error("Invalid CSV: Unclosed quotation mark.");
    }

    if (rows.length < 2) {
        throw new Error(
            "CSV must contain a header and recipient records."
        );
    }

    const headers = rows[0].map(header =>
        header.trim().toLowerCase().replace(/^\uFEFF/, "")
    );

    const nameIndex = headers.findIndex(header =>
        ["name", "recipient_name"].includes(header)
    );

    const emailIndex = headers.findIndex(header =>
        ["email", "recipient_email"].includes(header)
    );

    if (nameIndex === -1) {
        throw new Error(
            "CSV must contain a Name or recipient_name column."
        );
    }

    const recipients = rows.slice(1).map((columns, index) => {

        const name = (columns[nameIndex] || "").trim();

        const email = emailIndex === -1
            ? ""
            : (columns[emailIndex] || "").trim();

        if (!name) {
            throw new Error(
                `Recipient name is missing in CSV row ${index + 2}.`
            );
        }

        const recipient = {
            name: name
        };

        if (email) {
            recipient.email = email;
        }

        return recipient;

    });

    return recipients;

}


async function trackJobProgress(job) {

    const terminalStatuses = [
        "COMPLETED",
        "COMPLETED_WITH_ERRORS",
        "FAILED"
    ];

    const poll = async () => {

        try {

            const response = await fetch(
                `${API_BASE_URL}/api/jobs/${job.job_id}`
            );

            if (!response.ok) {
                throw new Error(
                    "Unable to retrieve job progress."
                );
            }

            const data = await response.json();

            job.status = data.status;
            job.total = data.total;
            job.completed = data.completed;
            job.failed = data.failed;
            job.remaining = data.remaining;
            job.certificates = data.certificates || [];

            renderJobs();
            updateStatistics();

            if (terminalStatuses.includes(data.status)) {

                showMessage(
                    `Job #${job.job_id} finished. ${data.completed} completed, ${data.failed} failed.`,
                    data.failed === 0
                );

                return;

            }

            setTimeout(poll, 2000);

        } catch (error) {

            showMessage(error.message);

        }

    };

    await poll();

}



function loadJobs() {

    // Refresh jobs available in the current browser session
    renderJobs();

    updateStatistics();

    showMessage("Dashboard refreshed.", true);

}

window.loadJobs = loadJobs;


function showMessage(text, success = false) {

    message.textContent = text;

    message.className = success ? "success" : "";

}


function resetFileNames() {

    document.getElementById("templateName").textContent =
        "Upload Certificate Template";

    document.getElementById("csvName").textContent =
        "Upload Recipient CSV";

}


function renderJobs() {

    const table = document.getElementById("jobsTable");

    if (jobs.length === 0) {

        table.innerHTML = `
            <tr>
                <td colspan="6" class="empty-message">
                    No generation jobs available.
                </td>
            </tr>
        `;

        return;

    }

    table.innerHTML = jobs.map(job => {

        const status = job.status.toLowerCase();

        const downloadLinks = job.certificates

            .filter(certificate =>
                certificate.status === "COMPLETED"
            )

            .map(certificate => `

                <a
                    class="download-link"
                    href="${API_BASE_URL}/api/certificates/${certificate.certificate_id}/download"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    ${escapeHtml(certificate.recipient_name)}
                </a>

            `)

            .join("<br>");

        const action = downloadLinks || "—";

        return `

            <tr>

                <td>
                    <strong>
                        ${escapeHtml(String(job.job_id))}
                    </strong>
                </td>

                <td>
                    ${escapeHtml(job.event_name)}
                </td>

                <td>
                    ${escapeHtml(job.created_at)}
                </td>

                <td>
                    ${escapeHtml(String(job.total))}
                </td>

                <td>
                    <span class="status ${status}">
                        ${escapeHtml(job.status)}
                    </span>
                </td>

                <td>
                    ${action}
                </td>

            </tr>

        `;

    }).join("");

}


function updateStatistics() {

    document.getElementById("totalJobs").textContent =
        jobs.length;

    document.getElementById("completedJobs").textContent =
        jobs.filter(job =>
            job.status === "COMPLETED"
        ).length;

    document.getElementById("processingJobs").textContent =
        jobs.filter(job =>
            ["QUEUED", "PROCESSING"].includes(job.status)
        ).length;

    document.getElementById("failedJobs").textContent =
        jobs.filter(job =>
            ["FAILED", "COMPLETED_WITH_ERRORS"].includes(job.status)
        ).length;

}


function scrollToCreate() {

    document.getElementById("create").scrollIntoView({
        behavior: "smooth"
    });

}

function escapeHtml(value) {

    return String(value).replace(/[&<>"']/g, char => ({

        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"

    })[char]);

}



renderJobs();

updateStatistics();
