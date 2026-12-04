const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const os = require("os");
const QRCode = require("qrcode");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

// slots[i] = { socketId: string, name: string } | null
const slots = Array(8).fill(null);

function broadcastSlots() {
  const publicSlots = slots.map((entry, idx) => ({
    slot: idx + 1,
    occupied: Boolean(entry),
    name: entry ? entry.name : null
  }));
  io.emit("slots_update", publicSlots);

  const hostSlots = slots.map((entry, idx) => ({
    slot: idx + 1,
    occupied: Boolean(entry),
    socketId: entry ? entry.socketId : null,
    name: entry ? entry.name : null
  }));
  io.to("hosts").emit("host_slots_detail", hostSlots);
}

io.on("connection", (socket) => {
  socket.on("register_host", async () => {
    socket.join("hosts");
    const controllerUrl = `http://${getLocalIP()}:${PORT}/controller.html`;
    let qrDataUrl = "";
    try {
      qrDataUrl = await QRCode.toDataURL(controllerUrl, {
        width: 180,
        margin: 1,
        color: { dark: "#14171f", light: "#ffffff" }
      });
    } catch (err) {
      console.error("QR error:", err);
    }

    socket.emit("host_info", { controllerUrl, qrDataUrl });
    broadcastSlots();
  });

  socket.on("join_controller", (payload, callback) => {
    const { name, slot } = payload || {};
    const cleanName = String(name || "").trim().slice(0, 14) || "Rider";
    const slotIdx = Number(slot) - 1;

    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx > 7) {
      return callback?.({ ok: false, message: "Pilih kuda #1 sampai #8 dulu" });
    }
    if (slots[slotIdx] !== null) {
      return callback?.({ ok: false, message: `Kuda #${slot} sudah dipakai pemain lain` });
    }

    const prevIdx = slots.findIndex((s) => s?.socketId === socket.id);
    if (prevIdx !== -1) slots[prevIdx] = null;

    slots[slotIdx] = { socketId: socket.id, name: cleanName };
    socket.data.slotIndex = slotIdx;
    broadcastSlots();
    callback?.({ ok: true, slot: slotIdx + 1, name: cleanName });
  });

  socket.on("control_input", (payload) => {
    const slotIndex = socket.data.slotIndex;
    if (slotIndex === undefined || !slots[slotIndex]) return;
    io.to("hosts").emit("player_input", {
      slotIndex,
      ...payload
    });
  });

  socket.on("push_controller_state", ({ targetSocketId, hud }) => {
    if (!targetSocketId || !hud) return;
    io.to(targetSocketId).emit("hud_update", hud);
  });

  socket.on("request_slots", () => {
    const publicSlots = slots.map((entry, idx) => ({
      slot: idx + 1,
      occupied: Boolean(entry),
      name: entry ? entry.name : null
    }));
    socket.emit("slots_update", publicSlots);
  });

  socket.on("disconnect", () => {
    const idx = slots.findIndex((s) => s?.socketId === socket.id);
    if (idx !== -1) {
      slots[idx] = null;
      broadcastSlots();
    }
  });
});

function getLocalIP() {
  const nets = os.networkInterfaces();
  let fallback = "localhost";
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        if (net.netmask !== "255.255.255.255") {
          if (name.toLowerCase().includes("wi-fi") || name.toLowerCase().includes("wlan")) {
            return net.address;
          }
          fallback = net.address;
        }
      }
    }
  }
  return fallback;
}

const PORT = 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Host Game : http://localhost:${PORT}`);
  console.log(`Controller: http://${getLocalIP()}:${PORT}/controller.html`);
});