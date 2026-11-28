import { useEffect, useState } from "react";
import { FaWhatsapp } from "react-icons/fa";
import CustomTable from "../../components/Table/CustomTable";
import { formatDate, getApiCall } from "../../utils/services";

const columns = [
  { name: "Customer Name", id: "name" },
  { name: "WhatsApp Number", id: "phoneNumber" },
  { name: "Last Salon Visit", id: "lastVisited" },
];

const RecipientList = ({ setConfigured }) => {
  const [preview, setPreview] = useState({ status: "loading", recipients: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getApiCall("reports/visit-reminders/preview?includeRecipients=true", (data) => {
      if (!active) return;
      if (Array.isArray(data?.recipients)) {
        setPreview({ status: "ready", recipients: data.recipients });
      } else {
        setPreview({ status: "error", recipients: [] });
      }
    }, (_, error) => {
      if (!active) return;
      if (error?.response?.status === 409) {
        setConfigured(false);
        return;
      }
      setPreview({ status: "error", recipients: [] });
    });
    return () => { active = false; };
  }, [attempt, setConfigured]);

  if (preview.status === "loading") {
    return <p role="status" className="text-secondary text-sm">Loading eligible recipients…</p>;
  }
  if (preview.status === "error") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p role="alert" className="text-red-600">Couldn’t load eligible recipients.</p>
        <button type="button" className="font-medium text-customPurple hover:underline" onClick={() => {
          setPreview({ status: "loading", recipients: [] });
          setAttempt((previous) => previous + 1);
        }}>Try again</button>
      </div>
    );
  }

  const rows = preview.recipients.map((recipient) => ({
    name: recipient.name || "—",
    phoneNumber: `+${recipient.phoneNumber}`,
    lastVisited: formatDate(recipient.lastVisited, true),
  }));
  if (!rows.length) {
    return <p role="status" className="text-secondary text-sm">No customers are eligible right now.</p>;
  }

  return (
    <>
      <p role="status" className="mb-3 text-secondary text-sm">
        {rows.length} eligible {rows.length === 1 ? "recipient" : "recipients"}
      </p>
      <CustomTable columns={columns} rows={rows} />
    </>
  );
};

const VisitReminderRecipients = () => {
  const [configured, setConfigured] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    getApiCall("reports/visit-reminders/status", (data) => {
      if (active) setConfigured(data?.configured === true);
    }, () => {});
    return () => { active = false; };
  }, []);

  if (!configured) return null;

  return (
    <section aria-labelledby="visit-reminder-heading" className="col-span-full border shadow-graph bg-white rounded-[16px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="visit-reminder-heading" className="flex items-center gap-2 text-xl 2xl:text-2xl text-black">
          <FaWhatsapp aria-hidden="true" className="text-customPurple" />
          WhatsApp Reminders
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="visit-reminder-recipients"
          className="rounded-md border border-customPurple px-3 py-2 text-sm font-medium text-customPurple hover:bg-purple-50"
          onClick={() => setOpen((previous) => !previous)}
        >
          {open ? "Hide eligible recipients" : "View eligible recipients"}
        </button>
      </div>
      <div id="visit-reminder-recipients" hidden={!open} className="mt-4">
        {open && <RecipientList setConfigured={setConfigured} />}
      </div>
    </section>
  );
};

export default VisitReminderRecipients;
