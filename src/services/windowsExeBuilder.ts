import JSZip from 'jszip';

const DEFAULT_PUBLISHED_APP_URL =
  'https://ais-pre-idpphxnzqjqipnpnbmp6st-422827412678.asia-southeast1.run.app';

export function getActiveAppUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin;
    if (!origin.includes('localhost') && !origin.includes('127.0.0.1')) {
      return origin;
    }
  }
  return DEFAULT_PUBLISHED_APP_URL;
}

/**
 * Generates a valid 32x32 32-bit RGBA Windows .ICO binary file for csc.exe /win32icon and /favicon.ico
 * featuring a dark studio background, glowing emerald/cyan border, and "SS" monogram.
 */
export function buildAppIconBytes(): Uint8Array {
  const width = 32;
  const height = 32;
  const xorSize = width * height * 4;
  const andSize = (width * height) / 8;
  const bihSize = 40;
  const imageSize = bihSize + xorSize + andSize;
  const totalSize = 6 + 16 + imageSize;

  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 1, true);

  // ICONDIRENTRY (16 bytes)
  buf[6] = width;
  buf[7] = height;
  buf[8] = 0;
  buf[9] = 0;
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, imageSize, true);
  view.setUint32(18, 22, true);

  // BITMAPINFOHEADER (40 bytes at offset 22)
  view.setUint32(22, bihSize, true);
  view.setInt32(26, width, true);
  view.setInt32(30, height * 2, true);
  view.setUint16(34, 1, true);
  view.setUint16(36, 32, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, xorSize + andSize, true);

  const isSChar = (cx: number, cy: number): boolean => {
    if (cy < 0 || cy > 15 || cx < 0 || cx > 8) return false;
    if (cy >= 0 && cy <= 2 && cx >= 1 && cx <= 8) return true;
    if (cy >= 6 && cy <= 8 && cx >= 1 && cx <= 7) return true;
    if (cy >= 13 && cy <= 15 && cx >= 0 && cx <= 7) return true;
    if (cy >= 1 && cy <= 7 && cx >= 0 && cx <= 2) return true;
    if (cy >= 7 && cy <= 14 && cx >= 6 && cx <= 8) return true;
    return false;
  };

  let offset = 62;
  for (let yBottom = 0; yBottom < height; yBottom++) {
    const yTop = height - 1 - yBottom;
    for (let x = 0; x < width; x++) {
      const dx = Math.min(x, width - 1 - x);
      const dy = Math.min(yTop, height - 1 - yTop);
      let r = 7, g = 21, b = 43, a = 255;
      if (dx + dy < 3) {
        r = 0; g = 0; b = 0; a = 0;
      } else if (x <= 1 || x >= width - 2 || yTop <= 1 || yTop >= height - 2 || dx + dy === 3) {
        r = 16; g = 185; b = 129; a = 255;
      } else if (x === 2 || x === width - 3 || yTop === 2 || yTop === height - 3) {
        r = 56; g = 189; b = 248; a = 255;
      } else if (isSChar(x - 6, yTop - 8)) {
        r = 56; g = 189; b = 248; a = 255;
      } else if (isSChar(x - 17, yTop - 8)) {
        r = 52; g = 211; b = 153; a = 255;
      }
      buf[offset++] = b;
      buf[offset++] = g;
      buf[offset++] = r;
      buf[offset++] = a;
    }
  }

  return buf;
}

export function buildCSharpDesktopAppSource(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const cleanUrl = (targetAppUrl || DEFAULT_PUBLISHED_APP_URL).replace(/\/+$/, '');
  return [
    'using System;',
    'using System.Diagnostics;',
    'using System.IO;',
    'using System.Net;',
    'using System.Net.Sockets;',
    'using System.Reflection;',
    'using System.Text;',
    'using System.Threading;',
    'using System.Windows.Forms;',
    '',
    '[assembly: AssemblyTitle("SS SMART META PRO")]',
    '[assembly: AssemblyDescription("SS SMART META PRO - AI Stock Metadata Desktop Studio")]',
    '[assembly: AssemblyCompany("MD. SHAMIM REZA")]',
    '[assembly: AssemblyProduct("SS SMART META PRO")]',
    '[assembly: AssemblyVersion("3.0.0.0")]',
    '',
    'namespace SSSmartMetaPro {',
    '    static class Program {',
    '        private static string uiRootDir = "";',
    '        private const int LOCAL_PORT = 45820;',
    '',
    '        private static bool IsPortListening(int port) {',
    '            try {',
    '                using (TcpClient c = new TcpClient()) {',
    '                    IAsyncResult ar = c.BeginConnect(IPAddress.Loopback, port, null, null);',
    '                    bool ok = ar.AsyncWaitHandle.WaitOne(250);',
    '                    if (ok && c.Connected) {',
    '                        c.EndConnect(ar);',
    '                        return true;',
    '                    }',
    '                }',
    '            } catch { }',
    '            return false;',
    '        }',
    '',
    '        private static void LaunchBrowserAppWindow(string url) {',
    '            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);',
    '            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);',
    '            string pf64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);',
    '            string sysDrive = Environment.GetEnvironmentVariable("SystemDrive");',
    '            if (string.IsNullOrEmpty(sysDrive)) sysDrive = "C:";',
    '            string q = ((char)34).ToString();',
    '',
    '            string[] browsers = new string[] {',
    '                Path.Combine(pf64, "Google/Chrome/Application/chrome.exe"),',
    '                Path.Combine(pf86, "Google/Chrome/Application/chrome.exe"),',
    '                Path.Combine(localApp, "Google/Chrome/Application/chrome.exe"),',
    '                sysDrive + "/Program Files/Google/Chrome/Application/chrome.exe",',
    '                sysDrive + "/Program Files (x86)/Google/Chrome/Application/chrome.exe",',
    '                Path.Combine(pf86, "Microsoft/Edge/Application/msedge.exe"),',
    '                Path.Combine(pf64, "Microsoft/Edge/Application/msedge.exe"),',
    '                sysDrive + "/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",',
    '                sysDrive + "/Program Files/Microsoft/Edge/Application/msedge.exe"',
    '            };',
    '',
    '            string profileDir = Path.Combine(Path.Combine(localApp, "SSSmartMetaPro"), "ChromeAppProfile");',
    '            try { Directory.CreateDirectory(profileDir); } catch { }',
    '',
    '            foreach (string rawPath in browsers) {',
    '                if (!string.IsNullOrEmpty(rawPath)) {',
    '                    string b = rawPath.Replace(\'/\', Path.DirectorySeparatorChar);',
    '                    if (File.Exists(b)) {',
    '                        ProcessStartInfo psi = new ProcessStartInfo();',
    '                        psi.FileName = b;',
    '                        psi.Arguments = "--app=" + q + url + q + " --user-data-dir=" + q + profileDir + q + " --enable-experimental-web-platform-features --enable-features=FileSystemAccessLocal --start-maximized --no-first-run --no-default-browser-check --disable-features=msEdgeFRE,msEdgeSidebarV2,msHub,msWelcomePage";',
    '                        psi.UseShellExecute = true;',
    '                        Process.Start(psi);',
    '                        return;',
    '                    }',
    '                }',
    '            }',
    '',
    '            ProcessStartInfo fallback = new ProcessStartInfo(url);',
    '            fallback.UseShellExecute = true;',
    '            Process.Start(fallback);',
    '        }',
    '',
    '        private static void SendHttpResponse(NetworkStream stream, string status, string contentType, byte[] body) {',
    '            try {',
    '                string crlf = ((char)13).ToString() + ((char)10).ToString();',
    '                string header = "HTTP/1.1 " + status + crlf +',
    '                    "Content-Type: " + contentType + crlf +',
    '                    "Content-Length: " + body.Length.ToString() + crlf +',
    '                    "Access-Control-Allow-Origin: *" + crlf +',
    '                    "Cache-Control: no-cache" + crlf +',
    '                    "Connection: close" + crlf + crlf;',
    '                byte[] headerBytes = Encoding.ASCII.GetBytes(header);',
    '                stream.Write(headerBytes, 0, headerBytes.Length);',
    '                if (body.Length > 0) {',
    '                    stream.Write(body, 0, body.Length);',
    '                }',
    '                stream.Flush();',
    '            } catch { }',
    '        }',
    '',
    '        private static void HandleClient(object state) {',
    '            TcpClient client = (TcpClient)state;',
    '            try {',
    '                client.ReceiveTimeout = 5000;',
    '                client.SendTimeout = 5000;',
    '                using (NetworkStream stream = client.GetStream()) {',
    '                    byte[] buffer = new byte[65536];',
    '                    int totalRead = 0;',
    '                    int headerEnd = -1;',
    '                    while (totalRead < buffer.Length) {',
    '                        int read = stream.Read(buffer, totalRead, buffer.Length - totalRead);',
    '                        if (read <= 0) break;',
    '                        totalRead += read;',
    '                        for (int i = 0; i <= totalRead - 4; i++) {',
    '                            if (buffer[i] == 13 && buffer[i + 1] == 10 && buffer[i + 2] == 13 && buffer[i + 3] == 10) {',
    '                                headerEnd = i + 4;',
    '                                break;',
    '                            }',
    '                        }',
    '                        if (headerEnd != -1) break;',
    '                    }',
    '                    if (totalRead <= 0) return;',
    '',
    '                    int hdrLen = headerEnd != -1 ? headerEnd : totalRead;',
    '                    string headerText = Encoding.ASCII.GetString(buffer, 0, hdrLen);',
    '                    string[] lines = headerText.Split(new char[] { (char)13, (char)10 }, StringSplitOptions.RemoveEmptyEntries);',
    '                    if (lines.Length == 0) return;',
    '',
    '                    string[] reqParts = lines[0].Split(\' \');',
    '                    if (reqParts.Length < 2) return;',
    '                    string method = reqParts[0].ToUpperInvariant();',
    '                    string rawUrl = reqParts[1];',
    '                    int qIdx = rawUrl.IndexOf(\'?\');',
    '                    string path = qIdx >= 0 ? rawUrl.Substring(0, qIdx) : rawUrl;',
    '',
    '                    int contentLength = 0;',
    '                    foreach (string line in lines) {',
    '                        if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) {',
    '                            string val = line.Substring(15).Trim();',
    '                            int.TryParse(val, out contentLength);',
    '                        }',
    '                    }',
    '',
    '                    string bodyText = "";',
    '                    if (method == "POST" && contentLength > 0 && headerEnd != -1) {',
    '                        byte[] bodyBytes = new byte[contentLength];',
    '                        int alreadyRead = totalRead - headerEnd;',
    '                        if (alreadyRead > 0) {',
    '                            int toCopy = Math.Min(alreadyRead, contentLength);',
    '                            Array.Copy(buffer, headerEnd, bodyBytes, 0, toCopy);',
    '                        }',
    '                        while (alreadyRead < contentLength) {',
    '                            int r = stream.Read(bodyBytes, alreadyRead, contentLength - alreadyRead);',
    '                            if (r <= 0) break;',
    '                            alreadyRead += r;',
    '                        }',
    '                        bodyText = Encoding.UTF8.GetString(bodyBytes);',
    '                    }',
    '',
    '                    string settingsFile = Path.Combine(uiRootDir, "user-settings.json");',
    '                    if (path == "/api/user-settings") {',
    '                        if (method == "POST" && bodyText.Length > 2) {',
    '                            string trimmed = bodyText.Trim();',
    '                            if (trimmed.StartsWith("{") && !trimmed.Contains("success")) {',
    '                                string q = ((char)34).ToString();',
    '                                trimmed = "{" + q + "success" + q + ":true," + trimmed.Substring(1);',
    '                            }',
    '                            try { File.WriteAllText(settingsFile, trimmed, Encoding.UTF8); } catch { }',
    '                            string q2 = ((char)34).ToString();',
    '                            SendHttpResponse(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{" + q2 + "success" + q2 + ":true}"));',
    '                            return;',
    '                        } else {',
    '                            if (File.Exists(settingsFile)) {',
    '                                byte[] sBytes = File.ReadAllBytes(settingsFile);',
    '                                SendHttpResponse(stream, "200 OK", "application/json; charset=utf-8", sBytes);',
    '                                return;',
    '                            }',
    '                            string q2 = ((char)34).ToString();',
    '                            SendHttpResponse(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{" + q2 + "success" + q2 + ":true," + q2 + "settings" + q2 + ":null}"));',
    '                            return;',
    '                        }',
    '                    }',
    '',
    '                    if (path.StartsWith("/api/")) {',
    '                        SendHttpResponse(stream, "404 Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Not Found"));',
    '                        return;',
    '                    }',
    '',
    '                    if (path == "/" || string.IsNullOrEmpty(path)) path = "/index.html";',
    '                    string relPath = path.TrimStart(\'/\').Replace(\'/\', Path.DirectorySeparatorChar);',
    '                    string fullPath = Path.Combine(uiRootDir, relPath);',
    '                    if (!File.Exists(fullPath) && path == "/favicon.ico") {',
    '                        string altIco = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app.ico");',
    '                        if (File.Exists(altIco)) fullPath = altIco;',
    '                    }',
    '                    if (!File.Exists(fullPath)) {',
    '                        fullPath = Path.Combine(uiRootDir, "index.html");',
    '                    }',
    '                    if (File.Exists(fullPath)) {',
    '                        string ext = Path.GetExtension(fullPath).ToLowerInvariant();',
    '                        string mime = "application/octet-stream";',
    '                        if (ext == ".html") mime = "text/html; charset=utf-8";',
    '                        else if (ext == ".js") mime = "application/javascript; charset=utf-8";',
    '                        else if (ext == ".css") mime = "text/css; charset=utf-8";',
    '                        else if (ext == ".ico") mime = "image/x-icon";',
    '                        else if (ext == ".svg") mime = "image/svg+xml";',
    '                        else if (ext == ".png") mime = "image/png";',
    '                        else if (ext == ".json") mime = "application/json; charset=utf-8";',
    '                        byte[] fileBytes = File.ReadAllBytes(fullPath);',
    '                        SendHttpResponse(stream, "200 OK", mime, fileBytes);',
    '                    } else {',
    '                        SendHttpResponse(stream, "404 Not Found", "text/plain", Encoding.ASCII.GetBytes("404"));',
    '                    }',
    '                }',
    '            } catch { } finally {',
    '                try { client.Close(); } catch { }',
    '            }',
    '        }',
    '',
    '        [STAThread]',
    '        static void Main() {',
    '            string baseDir = AppDomain.CurrentDomain.BaseDirectory;',
    '            string candidate1 = Path.Combine(baseDir, "ui");',
    '            string candidate2 = Path.Combine(Path.Combine(baseDir, "installer_core"), "ui");',
    '            if (File.Exists(Path.Combine(candidate1, "index.html"))) {',
    '                uiRootDir = candidate1;',
    '            } else if (File.Exists(Path.Combine(candidate2, "index.html"))) {',
    '                uiRootDir = candidate2;',
    '            }',
    '',
    '            if (!string.IsNullOrEmpty(uiRootDir)) {',
    '                string localUrl = "http://127.0.0.1:" + LOCAL_PORT.ToString() + "/?desktop=1";',
    '                if (IsPortListening(LOCAL_PORT)) {',
    '                    LaunchBrowserAppWindow(localUrl);',
    '                    return;',
    '                }',
    '                try {',
    '                    TcpListener listener = new TcpListener(IPAddress.Loopback, LOCAL_PORT);',
    '                    listener.Start();',
    '                    LaunchBrowserAppWindow(localUrl);',
    '                    while (true) {',
    '                        TcpClient client = listener.AcceptTcpClient();',
    '                        ThreadPool.QueueUserWorkItem(new WaitCallback(HandleClient), client);',
    '                    }',
    '                } catch {',
    '                    LaunchBrowserAppWindow(localUrl);',
    '                    return;',
    '                }',
    '            }',
    '',
    '            string baseUrl = "' + cleanUrl + '";',
    '            LaunchBrowserAppWindow(baseUrl + "/?desktop=1");',
    '        }',
    '    }',
    '}'
  ].join('\r\n');
}

export function buildCSharpSetupInstallerSource(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const cleanUrl = (targetAppUrl || DEFAULT_PUBLISHED_APP_URL).replace(/\/+$/, '');
  return [
    'using System;',
    'using System.Diagnostics;',
    'using System.Drawing;',
    'using System.IO;',
    'using System.Reflection;',
    'using System.Windows.Forms;',
    '',
    '[assembly: AssemblyTitle("SS SMART META PRO Setup Installer")]',
    '[assembly: AssemblyDescription("Windows Desktop Setup Installer for SS SMART META PRO")]',
    '[assembly: AssemblyCompany("MD. SHAMIM REZA")]',
    '[assembly: AssemblyProduct("SS SMART META PRO Desktop Installer")]',
    '[assembly: AssemblyVersion("3.0.0.0")]',
    '',
    'namespace SSSmartMetaInstaller {',
    '    public class InstallerForm : Form {',
    '        private CheckBox chkDesktop;',
    '        private CheckBox chkStartMenu;',
    '        private CheckBox chkLaunchNow;',
    '        private TextBox txtInstallDir;',
    '        private ProgressBar progressBar;',
    '        private Label lblStatus;',
    '        private Button btnInstall;',
    '        private Button btnCancel;',
    '        private const string DEFAULT_URL = "' + cleanUrl + '";',
    '',
    '        public InstallerForm() {',
    '            this.Text = "SS SMART META PRO - Windows Desktop Setup Installer (.EXE)";',
    '            this.Size = new Size(580, 440);',
    '            this.FormBorderStyle = FormBorderStyle.FixedDialog;',
    '            this.MaximizeBox = false;',
    '            this.StartPosition = FormStartPosition.CenterScreen;',
    '            this.BackColor = Color.FromArgb(10, 25, 47);',
    '            this.ForeColor = Color.White;',
    '            try {',
    '                Icon assocIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);',
    '                if (assocIcon != null) this.Icon = assocIcon;',
    '            } catch { }',
    '',
    '            Panel header = new Panel();',
    '            header.Dock = DockStyle.Top;',
    '            header.Height = 82;',
    '            header.BackColor = Color.FromArgb(7, 21, 43);',
    '',
    '            Label title = new Label();',
    '            title.Text = "SS SMART META PRO - DESKTOP INSTALLER";',
    '            title.Font = new Font("Segoe UI", 14.0f, FontStyle.Bold);',
    '            title.ForeColor = Color.FromArgb(56, 189, 248);',
    '            title.Location = new Point(22, 15);',
    '            title.AutoSize = true;',
    '',
    '            Label sub = new Label();',
    '            sub.Text = "Developed by MD. SHAMIM REZA  |  Windows Desktop Studio (.EXE)";',
    '            sub.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);',
    '            sub.ForeColor = Color.FromArgb(167, 243, 208);',
    '            sub.Location = new Point(24, 47);',
    '            sub.AutoSize = true;',
    '',
    '            header.Controls.Add(title);',
    '            header.Controls.Add(sub);',
    '            this.Controls.Add(header);',
    '',
    '            Label lblDir = new Label();',
    '            lblDir.Text = "Desktop App Installation Folder on this PC:";',
    '            lblDir.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);',
    '            lblDir.Location = new Point(24, 98);',
    '            lblDir.AutoSize = true;',
    '            this.Controls.Add(lblDir);',
    '',
    '            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);',
    '            string defaultDir = Path.Combine(Path.Combine(localApp, "Programs"), "SS_Smart_Meta_Pro");',
    '            txtInstallDir = new TextBox();',
    '            txtInstallDir.Text = defaultDir;',
    '            txtInstallDir.Location = new Point(24, 122);',
    '            txtInstallDir.Width = 515;',
    '            txtInstallDir.BackColor = Color.FromArgb(15, 34, 61);',
    '            txtInstallDir.ForeColor = Color.White;',
    '            txtInstallDir.BorderStyle = BorderStyle.FixedSingle;',
    '            txtInstallDir.Font = new Font("Consolas", 9.5f);',
    '            this.Controls.Add(txtInstallDir);',
    '',
    '            chkDesktop = new CheckBox();',
    '            chkDesktop.Text = "Create Desktop Shortcut Icon (SS SMART META PRO)";',
    '            chkDesktop.Checked = true;',
    '            chkDesktop.Location = new Point(24, 164);',
    '            chkDesktop.AutoSize = true;',
    '            chkDesktop.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);',
    '            chkDesktop.ForeColor = Color.FromArgb(167, 243, 208);',
    '            this.Controls.Add(chkDesktop);',
    '',
    '            chkStartMenu = new CheckBox();',
    '            chkStartMenu.Text = "Add to Windows Start Menu Programs";',
    '            chkStartMenu.Checked = true;',
    '            chkStartMenu.Location = new Point(24, 194);',
    '            chkStartMenu.AutoSize = true;',
    '            chkStartMenu.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);',
    '            this.Controls.Add(chkStartMenu);',
    '',
    '            chkLaunchNow = new CheckBox();',
    '            chkLaunchNow.Text = "Launch SS SMART META PRO Desktop App immediately";',
    '            chkLaunchNow.Checked = true;',
    '            chkLaunchNow.Location = new Point(24, 224);',
    '            chkLaunchNow.AutoSize = true;',
    '            chkLaunchNow.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);',
    '            this.Controls.Add(chkLaunchNow);',
    '',
    '            lblStatus = new Label();',
    '            lblStatus.Text = "Ready to install SS SMART META PRO Desktop App (.EXE) on this computer.";',
    '            lblStatus.Location = new Point(24, 266);',
    '            lblStatus.AutoSize = true;',
    '            lblStatus.Font = new Font("Segoe UI", 9.0f, FontStyle.Regular);',
    '            lblStatus.ForeColor = Color.FromArgb(203, 213, 225);',
    '            this.Controls.Add(lblStatus);',
    '',
    '            progressBar = new ProgressBar();',
    '            progressBar.Location = new Point(24, 292);',
    '            progressBar.Width = 515;',
    '            progressBar.Height = 22;',
    '            progressBar.Value = 0;',
    '            this.Controls.Add(progressBar);',
    '',
    '            btnInstall = new Button();',
    '            btnInstall.Text = "INSTALL DESKTOP APP (.EXE)";',
    '            btnInstall.Location = new Point(24, 334);',
    '            btnInstall.Size = new Size(395, 42);',
    '            btnInstall.BackColor = Color.FromArgb(16, 185, 129);',
    '            btnInstall.ForeColor = Color.Black;',
    '            btnInstall.FlatStyle = FlatStyle.Flat;',
    '            btnInstall.Font = new Font("Segoe UI", 11.0f, FontStyle.Bold);',
    '            btnInstall.Cursor = Cursors.Hand;',
    '            btnInstall.Click += new EventHandler(BtnInstall_Click);',
    '            this.Controls.Add(btnInstall);',
    '',
    '            btnCancel = new Button();',
    '            btnCancel.Text = "Close";',
    '            btnCancel.Location = new Point(430, 334);',
    '            btnCancel.Size = new Size(109, 42);',
    '            btnCancel.BackColor = Color.FromArgb(30, 41, 59);',
    '            btnCancel.ForeColor = Color.White;',
    '            btnCancel.FlatStyle = FlatStyle.Flat;',
    '            btnCancel.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);',
    '            btnCancel.Cursor = Cursors.Hand;',
    '            btnCancel.Click += new EventHandler(BtnCancel_Click);',
    '            this.Controls.Add(btnCancel);',
    '        }',
    '',
    '        private void BtnCancel_Click(object sender, EventArgs e) {',
    '            this.Close();',
    '        }',
    '',
    '        private void CopyDirRecursive(string sourceDir, string destDir) {',
    '            if (!Directory.Exists(sourceDir)) return;',
    '            Directory.CreateDirectory(destDir);',
    '            foreach (string file in Directory.GetFiles(sourceDir)) {',
    '                string destFile = Path.Combine(destDir, Path.GetFileName(file));',
    '                File.Copy(file, destFile, true);',
    '            }',
    '            foreach (string sub in Directory.GetDirectories(sourceDir)) {',
    '                string destSub = Path.Combine(destDir, Path.GetFileName(sub));',
    '                CopyDirRecursive(sub, destSub);',
    '            }',
    '        }',
    '',
    '        private void CreateShortcut(string shortcutPath, string targetExePath, string workDir, string iconPath) {',
    '            try {',
    '                Type t = Type.GetTypeFromProgID("WScript.Shell");',
    '                if (t == null) return;',
    '                object shell = Activator.CreateInstance(t);',
    '                object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { shortcutPath });',
    '                Type lnkType = lnk.GetType();',
    '                lnkType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { targetExePath });',
    '                lnkType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { workDir });',
    '                lnkType.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { "SS SMART META PRO - AI Stock Metadata Desktop Studio" });',
    '                lnkType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { iconPath + ",0" });',
    '                lnkType.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);',
    '            } catch { }',
    '        }',
    '',
    '        private void BtnInstall_Click(object sender, EventArgs e) {',
    '            try {',
    '                btnInstall.Enabled = false;',
    '                progressBar.Value = 15;',
    '                lblStatus.Text = "Preparing installation folder...";',
    '                Application.DoEvents();',
    '',
    '                foreach (Process p in Process.GetProcessesByName("SS_Smart_Meta_Pro")) {',
    '                    try { p.Kill(); p.WaitForExit(1500); } catch { }',
    '                }',
    '',
    '                string installDir = txtInstallDir.Text.Trim();',
    '                Directory.CreateDirectory(installDir);',
    '',
    '                progressBar.Value = 45;',
    '                lblStatus.Text = "Installing SS_Smart_Meta_Pro.exe & Desktop UI Bundle...";',
    '                Application.DoEvents();',
    '',
    '                string targetExe = Path.Combine(installDir, "SS_Smart_Meta_Pro.exe");',
    '                using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("SSSmartMetaPro.exe")) {',
    '                    if (resStream == null) {',
    '                        string localBeside = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "SS_Smart_Meta_Pro.exe");',
    '                        if (File.Exists(localBeside)) {',
    '                            File.Copy(localBeside, targetExe, true);',
    '                        } else {',
    '                            throw new Exception("Embedded application payload not found.");',
    '                        }',
    '                    } else {',
    '                        using (FileStream fs = new FileStream(targetExe, FileMode.Create, FileAccess.Write)) {',
    '                            byte[] buffer = new byte[8192];',
    '                            int bytesRead;',
    '                            while ((bytesRead = resStream.Read(buffer, 0, buffer.Length)) > 0) {',
    '                                fs.Write(buffer, 0, bytesRead);',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '',
    '                string baseDir = AppDomain.CurrentDomain.BaseDirectory;',
    '                string coreDir = Path.Combine(baseDir, "installer_core");',
    '                string srcIco = Path.Combine(coreDir, "app.ico");',
    '                string dstIco = Path.Combine(installDir, "app.ico");',
    '                if (File.Exists(srcIco)) {',
    '                    try { File.Copy(srcIco, dstIco, true); } catch { }',
    '                }',
    '',
    '                string srcUi1 = Path.Combine(coreDir, "ui");',
    '                string srcUi2 = Path.Combine(baseDir, "ui");',
    '                string dstUi = Path.Combine(installDir, "ui");',
    '                if (Directory.Exists(srcUi1)) {',
    '                    CopyDirRecursive(srcUi1, dstUi);',
    '                } else if (Directory.Exists(srcUi2)) {',
    '                    CopyDirRecursive(srcUi2, dstUi);',
    '                }',
    '',
    '                File.WriteAllText(Path.Combine(installDir, "app_url.txt"), DEFAULT_URL);',
    '',
    '                progressBar.Value = 85;',
    '                lblStatus.Text = "Creating Desktop & Start Menu shortcuts...";',
    '                Application.DoEvents();',
    '',
    '                string iconTarget = File.Exists(dstIco) ? dstIco : targetExe;',
    '                if (chkDesktop.Checked) {',
    '                    string desktopLnk = Path.Combine(',
    '                        Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),',
    '                        "SS SMART META PRO.lnk"',
    '                    );',
    '                    CreateShortcut(desktopLnk, targetExe, installDir, iconTarget);',
    '                }',
    '                if (chkStartMenu.Checked) {',
    '                    string startMenuDir = Path.Combine(',
    '                        Environment.GetFolderPath(Environment.SpecialFolder.Programs),',
    '                        "SS SMART META PRO"',
    '                    );',
    '                    Directory.CreateDirectory(startMenuDir);',
    '                    CreateShortcut(Path.Combine(startMenuDir, "SS SMART META PRO.lnk"), targetExe, installDir, iconTarget);',
    '                }',
    '',
    '                progressBar.Value = 100;',
    '                lblStatus.Text = "Installation Complete! Launching SS SMART META PRO...";',
    '                btnInstall.Text = "INSTALLED SUCCESSFULLY";',
    '                Application.DoEvents();',
    '',
    '                if (chkLaunchNow.Checked) {',
    '                    ProcessStartInfo psi = new ProcessStartInfo(targetExe);',
    '                    psi.WorkingDirectory = installDir;',
    '                    psi.UseShellExecute = true;',
    '                    Process.Start(psi);',
    '                }',
    '',
    '                this.Close();',
    '            } catch (Exception ex) {',
    '                btnInstall.Enabled = true;',
    '                MessageBox.Show("Installation Error: " + ex.Message, "Error", MessageBoxButtons.OK, MessageBoxIcon.Error);',
    '            }',
    '        }',
    '',
    '        [STAThread]',
    '        static void Main() {',
    '            Application.EnableVisualStyles();',
    '            Application.SetCompatibleTextRenderingDefault(false);',
    '            Application.Run(new InstallerForm());',
    '        }',
    '    }',
    '}'
  ].join('\r\n');
}

function toBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf-8').toString('base64');
  }
  return btoa(unescape(encodeURIComponent(str)));
}

function splitBase64IntoEchoLines(b64: string, targetFileExpr: string): string[] {
  const chunkSize = 76;
  const out: string[] = [];
  for (let i = 0; i < b64.length; i += chunkSize) {
    const chunk = b64.slice(i, i + chunkSize);
    if (i === 0) {
      out.push(`> "${targetFileExpr}" echo ${chunk}`);
    } else {
      out.push(`>> "${targetFileExpr}" echo ${chunk}`);
    }
  }
  return out;
}

export function buildWindowsExeBatchScript(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const appCs = buildCSharpDesktopAppSource(targetAppUrl);
  const setupCs = buildCSharpSetupInstallerSource(targetAppUrl);
  const appB64Lines = splitBase64IntoEchoLines(toBase64Utf8(appCs), '%CORE_DIR%\\app.b64');
  const setupB64Lines = splitBase64IntoEchoLines(toBase64Utf8(setupCs), '%CORE_DIR%\\setup.b64');

  const lines: string[] = [
    '@echo off',
    'title SS SMART META PRO - Windows Desktop .EXE Builder',
    'color 0B',
    'cd /d "%~dp0"',
    'taskkill /f /im SS_Smart_Meta_Pro.exe >nul 2>&1',
    'echo ============================================================================',
    'echo    SS SMART META PRO - WINDOWS DESKTOP .EXE INSTALLER GENERATOR',
    'echo    Developed by MD. SHAMIM REZA  ^|  Standalone Windows Desktop Studio',
    'echo ============================================================================',
    'echo.',
    'echo [1/4] Locating built-in Windows .NET C# Compiler (csc.exe)...',
    'set "CSC_PATH="',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework64\\v3.5\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework64\\v3.5\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework\\v3.5\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework\\v3.5\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'echo [ERROR] Microsoft .NET Framework C# compiler (csc.exe) was not found.',
    'pause',
    'exit /b 1',
    '',
    ':found_csc',
    'echo       Found compiler: %CSC_PATH%',
    'set "CORE_DIR=%~dp0installer_core"',
    'if not exist "%CORE_DIR%" mkdir "%CORE_DIR%"',
    '',
    'if exist "%CORE_DIR%\\SSSmartMetaApp.cs" goto :have_app_cs',
    ...appB64Lines,
    'certutil -f -decode "%CORE_DIR%\\app.b64" "%CORE_DIR%\\SSSmartMetaApp.cs" >nul 2>&1',
    'del /q "%CORE_DIR%\\app.b64" >nul 2>&1',
    ':have_app_cs',
    '',
    'if exist "%CORE_DIR%\\SSSmartMetaSetup.cs" goto :have_setup_cs',
    ...setupB64Lines,
    'certutil -f -decode "%CORE_DIR%\\setup.b64" "%CORE_DIR%\\SSSmartMetaSetup.cs" >nul 2>&1',
    'del /q "%CORE_DIR%\\setup.b64" >nul 2>&1',
    ':have_setup_cs',
    '',
    'set "ICON_ARG="',
    'if exist "%CORE_DIR%\\app.ico" set "ICON_ARG=/win32icon:%CORE_DIR%\\app.ico"',
    '',
    'echo [2/4] Compiling Standalone Desktop App (SS_Smart_Meta_Pro.exe)...',
    '"%CSC_PATH%" /nologo /target:winexe %ICON_ARG% /out:"%~dp0SS_Smart_Meta_Pro.exe" /r:System.dll /r:System.Windows.Forms.dll "%CORE_DIR%\\SSSmartMetaApp.cs"',
    'if errorlevel 1 goto :compile_error',
    '',
    'echo [3/4] Compiling Standalone Windows Setup Installer (SS_Smart_Meta_Setup_Installer.exe)...',
    '"%CSC_PATH%" /nologo /target:winexe %ICON_ARG% /out:"%~dp0SS_Smart_Meta_Setup_Installer.exe" /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /resource:"%~dp0SS_Smart_Meta_Pro.exe",SSSmartMetaPro.exe "%CORE_DIR%\\SSSmartMetaSetup.cs"',
    'if errorlevel 1 goto :compile_error',
    '',
    'echo.',
    'echo [4/4] Launching Windows Desktop Setup Installer...',
    'start "" "%~dp0SS_Smart_Meta_Setup_Installer.exe"',
    'exit /b 0',
    '',
    ':compile_error',
    'echo.',
    'echo [ERROR] Could not compile .EXE files. Please make sure you extracted the ZIP folder first.',
    'pause',
    'exit /b 1'
  ];
  return lines.join('\r\n');
}

export function buildDirectInstallBatchScript(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const cleanUrl = (targetAppUrl || DEFAULT_PUBLISHED_APP_URL).replace(/\/+$/, '');
  const appCs = buildCSharpDesktopAppSource(cleanUrl);
  const appB64Lines = splitBase64IntoEchoLines(toBase64Utf8(appCs), '%CORE_DIR%\\app.b64');

  const lines: string[] = [
    '@echo off',
    'title SS SMART META PRO - Direct 1-Click Desktop Installer',
    'color 0A',
    'cd /d "%~dp0"',
    'taskkill /f /im SS_Smart_Meta_Pro.exe >nul 2>&1',
    'echo ============================================================================',
    'echo    SS SMART META PRO - 1-CLICK DIRECT DESKTOP INSTALLER (.EXE)',
    'echo    Developed by MD. SHAMIM REZA  ^|  Windows Desktop Studio',
    'echo ============================================================================',
    'echo.',
    'set "INSTALL_DIR=%LOCALAPPDATA%\\Programs\\SS_Smart_Meta_Pro"',
    'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
    '> "%INSTALL_DIR%\\app_url.txt" echo ' + cleanUrl,
    '',
    'set "CSC_PATH="',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework64\\v3.5\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework64\\v3.5\\csc.exe"',
    'if not "%CSC_PATH%"=="" goto :found_csc',
    'if exist "%SystemRoot%\\Microsoft.NET\\Framework\\v3.5\\csc.exe" set "CSC_PATH=%SystemRoot%\\Microsoft.NET\\Framework\\v3.5\\csc.exe"',
    '',
    ':found_csc',
    'set "CORE_DIR=%~dp0installer_core"',
    'if not exist "%CORE_DIR%" mkdir "%CORE_DIR%"',
    'if exist "%CORE_DIR%\\SSSmartMetaApp.cs" goto :have_app_cs',
    ...appB64Lines,
    'certutil -f -decode "%CORE_DIR%\\app.b64" "%CORE_DIR%\\SSSmartMetaApp.cs" >nul 2>&1',
    'del /q "%CORE_DIR%\\app.b64" >nul 2>&1',
    ':have_app_cs',
    '',
    'if exist "%CORE_DIR%\\app.ico" copy /y "%CORE_DIR%\\app.ico" "%INSTALL_DIR%\\app.ico" >nul 2>&1',
    'if exist "%CORE_DIR%\\ui" xcopy /s /e /i /y "%CORE_DIR%\\ui" "%INSTALL_DIR%\\ui" >nul 2>&1',
    '',
    'set "ICON_ARG="',
    'if exist "%CORE_DIR%\\app.ico" set "ICON_ARG=/win32icon:%CORE_DIR%\\app.ico"',
    '',
    'if "%CSC_PATH%"=="" goto :skip_exe_compile',
    'echo [1/3] Building SS_Smart_Meta_Pro.exe Desktop App...',
    '"%CSC_PATH%" /nologo /target:winexe %ICON_ARG% /out:"%INSTALL_DIR%\\SS_Smart_Meta_Pro.exe" /r:System.dll /r:System.Windows.Forms.dll "%CORE_DIR%\\SSSmartMetaApp.cs"',
    'copy /y "%INSTALL_DIR%\\SS_Smart_Meta_Pro.exe" "%~dp0SS_Smart_Meta_Pro.exe" >nul 2>&1',
    ':skip_exe_compile',
    '',
    'echo [2/3] Creating Desktop and Start Menu Shortcuts with Custom App Icon...',
    'set "VBS_FILE=%TEMP%\\ss_create_shortcut.vbs"',
    '> "%VBS_FILE%" echo Set ws = CreateObject("WScript.Shell")',
    '>> "%VBS_FILE%" echo desktopPath = ws.SpecialFolders("Desktop")',
    '>> "%VBS_FILE%" echo Set lnk = ws.CreateShortcut(desktopPath ^& "\\SS SMART META PRO.lnk")',
    '>> "%VBS_FILE%" echo lnk.TargetPath = "%INSTALL_DIR%\\SS_Smart_Meta_Pro.exe"',
    '>> "%VBS_FILE%" echo lnk.WorkingDirectory = "%INSTALL_DIR%"',
    '>> "%VBS_FILE%" echo lnk.IconLocation = "%INSTALL_DIR%\\app.ico,0"',
    '>> "%VBS_FILE%" echo lnk.Description = "SS SMART META PRO - AI Stock Metadata Desktop Studio"',
    '>> "%VBS_FILE%" echo lnk.Save',
    'cscript //nologo "%VBS_FILE%" >nul 2>&1',
    'del /q "%VBS_FILE%" >nul 2>&1',
    '',
    'echo [3/3] Launching SS SMART META PRO Desktop App now...',
    'if exist "%INSTALL_DIR%\\SS_Smart_Meta_Pro.exe" start "" /d "%INSTALL_DIR%" "%INSTALL_DIR%\\SS_Smart_Meta_Pro.exe"',
    'exit /b 0'
  ];
  return lines.join('\r\n');
}

export function buildVbsOneClickLauncher(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const cleanUrl = (targetAppUrl || DEFAULT_PUBLISHED_APP_URL).replace(/\/+$/, '');
  const lines = [
    'On Error Resume Next',
    'Set ws = CreateObject("WScript.Shell")',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)',
    'batPath = scriptDir & "\\BUILD_WINDOWS_EXE_INSTALLER.bat"',
    'If fso.FileExists(batPath) Then',
    '    ws.Run "cmd.exe /c """ & batPath & """", 1, False',
    'Else',
    '    ws.Run "' + cleanUrl + '/?desktop=1", 1, False',
    'End If'
  ];
  return lines.join('\r\n');
}

export function buildReadmeInstructions(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const lines = [
    '================================================================================',
    '   SS SMART META PRO - WINDOWS PC DESKTOP .EXE INSTALLER SYSTEM',
    '   Developed by MD. SHAMIM REZA (Admin Exclusive)',
    '================================================================================',
    '',
    'গুরুত্বপূর্ণ নির্দেশনা (অবশ্যই আগে ZIP ফাইলটি Extract / Unzip করে নিন):',
    '--------------------------------------------------------------------------------',
    '• ডাউনলোড করা ZIP ফাইলটির ওপর Right-Click করে "Extract All..." দিন।',
    '• এরপর Extract হওয়া ফোল্ডারের ভেতরে গিয়ে যেকোনো একটিতে ডাবল-ক্লিক করুন:',
    '',
    '  ১. BUILD_WINDOWS_EXE_INSTALLER.bat',
    '     --> এটিতে ডাবল-ক্লিক করলে ২ সেকেন্ডের মধ্যে ফোল্ডারের ভেতরেই আসল কাস্টম আইকনসহ',
    '         ২টি Windows .EXE ফাইল তৈরি হবে:',
    '         (ক) SS_Smart_Meta_Setup_Installer.exe  (মূল Windows Desktop Setup Installer)',
    '         (খ) SS_Smart_Meta_Pro.exe              (সরাসরি পোর্টেবল Desktop App .EXE)',
    '         এবং সাথে সাথেই গ্রাফিক্যাল Setup Installer উইন্ডো ওপেন হবে!',
    '',
    '  ২. DIRECT_INSTALL_NOW.bat',
    '     --> এটিতে ডাবল-ক্লিক করলে ১ ক্লিকে সরাসরি আপনার পিসির Desktop-এ কাস্টম "SS" আইকনসহ',
    '         "SS SMART META PRO" ডেস্কটপ অ্যাপ ইনস্টল হয়ে যাবে এবং কোনো Google Sign-In',
    '         ছাড়াই সরাসরি লোকাল ডেস্কটপ অ্যাপ উইন্ডো চালু হবে!',
    '',
    'Live Cloud Sync URL: ' + targetAppUrl,
    '================================================================================'
  ];
  return lines.join('\r\n');
}

export async function downloadWindowsExeBuilderZip(
  customAppUrl?: string
): Promise<{ filename: string }> {
  const appUrl = customAppUrl || getActiveAppUrl();
  const zip = new JSZip();

  const buildBatContent = buildWindowsExeBatchScript(appUrl);
  const directBatContent = buildDirectInstallBatchScript(appUrl);
  const vbsLauncherContent = buildVbsOneClickLauncher(appUrl);
  const readmeContent = buildReadmeInstructions(appUrl);
  const appCs = buildCSharpDesktopAppSource(appUrl);
  const setupCs = buildCSharpSetupInstallerSource(appUrl);
  const iconBytes = buildAppIconBytes();

  zip.file('BUILD_WINDOWS_EXE_INSTALLER.bat', buildBatContent);
  zip.file('DIRECT_INSTALL_NOW.bat', directBatContent);
  zip.file('OPEN_INSTALLER_BUILDER.vbs', vbsLauncherContent);
  zip.file('README_BANGLA_INSTRUCTIONS.txt', readmeContent);
  zip.file('installer_core/SSSmartMetaApp.cs', appCs);
  zip.file('installer_core/SSSmartMetaSetup.cs', setupCs);
  zip.file('installer_core/app.ico', iconBytes);
  zip.file('installer_core/ui/favicon.ico', iconBytes);

  // Package the compiled production UI bundle + saved user settings directly into installer_core/ui/
  // so SS_Smart_Meta_Pro.exe runs locally on 127.0.0.1:45820 without EVER asking for Google Sign-In!
  try {
    const res = await fetch('/api/desktop-ui-bundle');
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && Array.isArray(data.files)) {
        for (const f of data.files) {
          if (f && typeof f.path === 'string' && typeof f.base64 === 'string') {
            zip.file(`installer_core/ui/${f.path}`, f.base64, { base64: true });
          }
        }
      }
    }
  } catch {}

  // Also include current browser localStorage settings as fallback user-settings.json
  try {
    const rawLocal = localStorage.getItem('ai-metadata-pro-config-v5');
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      const localPayload = JSON.stringify({
        success: true,
        settings: parsed.settings || null,
        apiConfig: parsed.apiConfig || null,
        activeKey: parsed.activeKey || null
      });
      zip.file('installer_core/ui/user-settings.json', localPayload);
    }
  } catch {}

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = 'SS_Smart_Meta_Pro_Windows_EXE_Installer_Builder.zip';

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  return { filename };
}
