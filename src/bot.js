import {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder
} from "discord.js";
import { pool } from "./db.js";
import { makeKey } from "./keys.js";

const adminIds = new Set((process.env.ADMIN_USER_IDS || "").split(",").map(x => x.trim()).filter(Boolean));
const commands = [
  new SlashCommandBuilder().setName("key-create").setDescription("Tạo key bản quyền")
    .addIntegerOption(o => o.setName("devices").setDescription("Số thiết bị tối đa").setMinValue(1).setMaxValue(20).setRequired(true))
    .addIntegerOption(o => o.setName("days").setDescription("Số ngày hiệu lực (0 = vĩnh viễn)").setMinValue(0).setMaxValue(36500).setRequired(true))
    .addStringOption(o => o.setName("product").setDescription("Tên sản phẩm").setMaxLength(80)),
  new SlashCommandBuilder().setName("key-list").setDescription("Liệt kê 10 key gần nhất"),
  new SlashCommandBuilder().setName("key-info").setDescription("Xem thông tin key")
    .addStringOption(o => o.setName("key").setDescription("Mã key").setRequired(true)),
  new SlashCommandBuilder().setName("key-revoke").setDescription("Khóa key")
    .addStringOption(o => o.setName("key").setDescription("Mã key").setRequired(true)),
  new SlashCommandBuilder().setName("key-reset-devices").setDescription("Xóa liên kết thiết bị của key")
    .addStringOption(o => o.setName("key").setDescription("Mã key").setRequired(true))
].map(c => c.toJSON());

async function audit(actor, action, key, details = "") {
  await pool.query("INSERT INTO audit_logs(actor,action,license_key,details) VALUES($1,$2,$3,$4)", [actor, action, key, details]);
}
function adminOnly(interaction) {
  return adminIds.has(interaction.user.id);
}

export async function startBot() {
  if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID) throw new Error("Missing DISCORD_TOKEN or CLIENT_ID");
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  if (process.env.GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: commands });
  } else {
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
  }
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.on("interactionCreate", async i => {
    if (!i.isChatInputCommand()) return;
    if (!adminOnly(i)) return i.reply({ content: "Bạn không có quyền quản lý key.", ephemeral: true });
    try {
      if (i.commandName === "key-create") {
        const key = makeKey();
        const devices = i.options.getInteger("devices", true);
        const days = i.options.getInteger("days", true);
        const product = i.options.getString("product") || "Lightning Client";
        const expires = days === 0 ? null : new Date(Date.now() + days * 86400000);
        await pool.query(
          "INSERT INTO licenses(license_key,owner_discord_id,product,max_devices,expires_at) VALUES($1,$2,$3,$4,$5)",
          [key, i.user.id, product, devices, expires]
        );
        await audit(i.user.id, "create", key, `devices=${devices}; days=${days}`);
        return i.reply({ content: `Đã tạo key: \`${key}\`\nSản phẩm: ${product}\nThiết bị tối đa: ${devices}\nHạn: ${expires ? expires.toISOString() : "Vĩnh viễn"}`, ephemeral: true });
      }
      const key = i.options.getString("key");
      if (i.commandName === "key-list") {
        const r = await pool.query("SELECT license_key,product,status,max_devices,expires_at FROM licenses ORDER BY id DESC LIMIT 10");
        const body = r.rows.map(x => `\`${x.license_key}\` • ${x.status} • ${x.max_devices} thiết bị • ${x.expires_at ? new Date(x.expires_at).toLocaleDateString("vi-VN") : "Vĩnh viễn"}`).join("\n") || "Chưa có key.";
        return i.reply({ content: body, ephemeral: true });
      }
      const found = await pool.query("SELECT * FROM licenses WHERE license_key=$1", [key.trim().toUpperCase()]);
      if (!found.rowCount) return i.reply({ content: "Không tìm thấy key.", ephemeral: true });
      const lic = found.rows[0];
      if (i.commandName === "key-info") {
        const d = await pool.query("SELECT device_hash,first_seen,last_seen FROM license_devices WHERE license_id=$1", [lic.id]);
        return i.reply({ content: `Key: \`${lic.license_key}\`\nTrạng thái: ${lic.status}\nSản phẩm: ${lic.product}\nThiết bị: ${d.rowCount}/${lic.max_devices}\nHạn: ${lic.expires_at || "Vĩnh viễn"}`, ephemeral: true });
      }
      if (i.commandName === "key-revoke") {
        await pool.query("UPDATE licenses SET status='revoked' WHERE id=$1", [lic.id]);
        await audit(i.user.id, "revoke", lic.license_key);
        return i.reply({ content: `Đã khóa key \`${lic.license_key}\`.`, ephemeral: true });
      }
      if (i.commandName === "key-reset-devices") {
        await pool.query("DELETE FROM license_devices WHERE license_id=$1", [lic.id]);
        await audit(i.user.id, "reset-devices", lic.license_key);
        return i.reply({ content: `Đã xóa toàn bộ thiết bị đã gắn với \`${lic.license_key}\`.`, ephemeral: true });
      }
    } catch (e) {
      console.error(e);
      if (i.replied || i.deferred) return i.followUp({ content: "Lỗi xử lý lệnh. Kiểm tra log máy chủ.", ephemeral: true });
      return i.reply({ content: "Lỗi xử lý lệnh. Kiểm tra log máy chủ.", ephemeral: true });
    }
  });
  await client.login(process.env.DISCORD_TOKEN);
  console.log(`Discord bot online: ${client.user.tag}`);
}
