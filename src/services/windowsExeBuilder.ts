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

export function buildCSharpDesktopAppSource(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const cleanUrl = (targetAppUrl || DEFAULT_PUBLISHED_APP_URL).replace(/\/+$/, '');
  return `using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("SS SMART META PRO")]
[assembly: AssemblyDescription("SS SMART META PRO - AI Stock Metadata Desktop Studio (Auto-Updating)")]
[assembly: AssemblyCompany("MD. SHAMIM REZA")]
[assembly: AssemblyProduct("SS SMART META PRO")]
[assembly: AssemblyVersion("3.0.0.0")]

namespace SSSmartMetaPro {
    static class Program {
        [STAThread]
        static void Main() {
            string baseUrl = "${cleanUrl}";
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string localUrlFile = Path.Combine(baseDir, "app_url.txt");
            if (File.Exists(localUrlFile)) {
                try {
                    string custom = File.ReadAllText(localUrlFile).Trim();
                    if (custom.StartsWith("http")) baseUrl = custom.TrimEnd('/');
                } catch { }
            }

            // Live Cloud Auto-Update URL: every launch syncs the latest published version & Admin Panel rules
            long cacheBust = DateTime.UtcNow.Ticks;
            string targetUrl = baseUrl + "/?desktop=1&sync=1&autoupdate=1&v=" + cacheBust.ToString();

            string userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "SS_Smart_Meta_Pro",
                "DesktopProfile"
            );
            try { Directory.CreateDirectory(userDataDir); } catch { }

            string[] browsers = new string[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft\\\\Edge\\\\Application\\\\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft\\\\Edge\\\\Application\\\\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google\\\\Chrome\\\\Application\\\\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google\\\\Chrome\\\\Application\\\\chrome.exe")
            };

            foreach (string b in browsers) {
                if (File.Exists(b)) {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = b;
                    psi.Arguments = "--app=\\"" + targetUrl + "\\" --user-data-dir=\\"" + userDataDir + "\\" --start-maximized --no-first-run --no-default-browser-check";
                    psi.UseShellExecute = true;
                    Process.Start(psi);
                    return;
                }
            }

            Process.Start(new ProcessStartInfo(targetUrl) { UseShellExecute = true });
        }
    }
}
`;
}

export function buildCSharpSetupInstallerSource(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const cleanUrl = (targetAppUrl || DEFAULT_PUBLISHED_APP_URL).replace(/\/+$/, '');
  return `using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("SS SMART META PRO Setup Installer")]
[assembly: AssemblyDescription("Windows Setup Installer for SS SMART META PRO (Auto-Update Enabled)")]
[assembly: AssemblyCompany("MD. SHAMIM REZA")]
[assembly: AssemblyProduct("SS SMART META PRO Installer")]
[assembly: AssemblyVersion("3.0.0.0")]

namespace SSSmartMetaInstaller {
    public class InstallerForm : Form {
        private CheckBox chkDesktop;
        private CheckBox chkStartMenu;
        private CheckBox chkLaunchNow;
        private TextBox txtInstallDir;
        private ProgressBar progressBar;
        private Label lblStatus;
        private Button btnInstall;
        private Button btnCancel;
        private const string DEFAULT_URL = "${cleanUrl}";

        public InstallerForm() {
            this.Text = "SS SMART META PRO - Windows Setup Installer (Auto-Update Enabled)";
            this.Size = new Size(580, 440);
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = Color.FromArgb(10, 25, 47);
            this.ForeColor = Color.White;

            Panel header = new Panel() { Dock = DockStyle.Top, Height = 82, BackColor = Color.FromArgb(7, 21, 43) };
            Label title = new Label() {
                Text = "SS SMART META PRO - WINDOWS INSTALLER",
                Font = new Font("Segoe UI", 14.5f, FontStyle.Bold),
                ForeColor = Color.FromArgb(56, 189, 248),
                Location = new Point(22, 15),
                AutoSize = true
            };
            Label sub = new Label() {
                Text = "Developed by MD. SHAMIM REZA  |  Auto-Update Cloud Sync Enabled",
                Font = new Font("Segoe UI", 9.5f, FontStyle.Regular),
                ForeColor = Color.FromArgb(167, 243, 208),
                Location = new Point(24, 47),
                AutoSize = true
            };
            header.Controls.Add(title);
            header.Controls.Add(sub);
            this.Controls.Add(header);

            Label lblDir = new Label() {
                Text = "Installation Folder on this PC:",
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                Location = new Point(24, 98),
                AutoSize = true
            };
            this.Controls.Add(lblDir);

            string defaultDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "SS_Smart_Meta_Pro"
            );
            txtInstallDir = new TextBox() {
                Text = defaultDir,
                Location = new Point(24, 122),
                Width = 515,
                BackColor = Color.FromArgb(15, 34, 61),
                ForeColor = Color.White,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Consolas", 9.5f)
            };
            this.Controls.Add(txtInstallDir);

            chkDesktop = new CheckBox() {
                Text = "Create Desktop Shortcut (SS SMART META PRO)",
                Checked = true,
                Location = new Point(24, 164),
                AutoSize = true,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                ForeColor = Color.FromArgb(167, 243, 208)
            };
            this.Controls.Add(chkDesktop);

            chkStartMenu = new CheckBox() {
                Text = "Add to Windows Start Menu Programs",
                Checked = true,
                Location = new Point(24, 194),
                AutoSize = true,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Regular)
            };
            this.Controls.Add(chkStartMenu);

            chkLaunchNow = new CheckBox() {
                Text = "Launch SS SMART META PRO immediately after installation",
                Checked = true,
                Location = new Point(24, 224),
                AutoSize = true,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Regular)
            };
            this.Controls.Add(chkLaunchNow);

            lblStatus = new Label() {
                Text = "Ready to install SS SMART META PRO (Auto-Updates automatically when app updates).",
                Location = new Point(24, 266),
                AutoSize = true,
                Font = new Font("Segoe UI", 9f, FontStyle.Regular),
                ForeColor = Color.FromArgb(203, 213, 225)
            };
            this.Controls.Add(lblStatus);

            progressBar = new ProgressBar() {
                Location = new Point(24, 292),
                Width = 515,
                Height = 22,
                Value = 0
            };
            this.Controls.Add(progressBar);

            btnInstall = new Button() {
                Text = "INSTALL NOW (.EXE)",
                Location = new Point(24, 334),
                Size = new Size(395, 42),
                BackColor = Color.FromArgb(16, 185, 129),
                ForeColor = Color.Black,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 11f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            btnInstall.Click += BtnInstall_Click;
            this.Controls.Add(btnInstall);

            btnCancel = new Button() {
                Text = "Close",
                Location = new Point(430, 334),
                Size = new Size(109, 42),
                BackColor = Color.FromArgb(30, 41, 59),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            btnCancel.Click += (s, e) => this.Close();
            this.Controls.Add(btnCancel);
        }

        private void CreateShortcut(string shortcutPath, string targetExePath, string workDir) {
            try {
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                if (t == null) return;
                dynamic shell = Activator.CreateInstance(t);
                dynamic lnk = shell.CreateShortcut(shortcutPath);
                lnk.TargetPath = targetExePath;
                lnk.WorkingDirectory = workDir;
                lnk.Description = "SS SMART META PRO - AI Stock Metadata Desktop Studio";
                lnk.IconLocation = targetExePath + ",0";
                lnk.Save();
            } catch { }
        }

        private void BtnInstall_Click(object sender, EventArgs e) {
            try {
                btnInstall.Enabled = false;
                progressBar.Value = 20;
                lblStatus.Text = "Creating installation folder...";
                Application.DoEvents();

                string installDir = txtInstallDir.Text.Trim();
                Directory.CreateDirectory(installDir);

                progressBar.Value = 55;
                lblStatus.Text = "Installing SS_Smart_Meta_Pro.exe (Auto-Update Enabled)...";
                Application.DoEvents();

                string targetExe = Path.Combine(installDir, "SS_Smart_Meta_Pro.exe");
                using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("SSSmartMetaPro.exe")) {
                    if (resStream == null) {
                        throw new Exception("Embedded application payload not found.");
                    }
                    using (FileStream fs = new FileStream(targetExe, FileMode.Create, FileAccess.Write)) {
                        resStream.CopyTo(fs);
                    }
                }
                File.WriteAllText(Path.Combine(installDir, "app_url.txt"), DEFAULT_URL);

                progressBar.Value = 85;
                lblStatus.Text = "Creating Desktop & Start Menu shortcuts...";
                Application.DoEvents();

                if (chkDesktop.Checked) {
                    string desktopLnk = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                        "SS SMART META PRO.lnk"
                    );
                    CreateShortcut(desktopLnk, targetExe, installDir);
                }
                if (chkStartMenu.Checked) {
                    string startMenuDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                        "SS SMART META PRO"
                    );
                    Directory.CreateDirectory(startMenuDir);
                    CreateShortcut(Path.Combine(startMenuDir, "SS SMART META PRO.lnk"), targetExe, installDir);
                }

                progressBar.Value = 100;
                lblStatus.Text = "Installation Complete! SS SMART META PRO is installed.";
                btnInstall.Text = "INSTALLED SUCCESSFULLY";
                Application.DoEvents();

                if (chkLaunchNow.Checked) {
                    Process.Start(new ProcessStartInfo(targetExe) { UseShellExecute = true });
                }

                MessageBox.Show(
                    "SS SMART META PRO সফলভাবে আপনার Windows PC-তে ইনস্টল হয়েছে!\\n\\n" +
                    "• Desktop-এ 'SS SMART META PRO' শর্টকাট তৈরি হয়েছে।\\n" +
                    "• Auto-Update সক্রিয়: মূল অ্যাপে বা অ্যাডমিন প্যানেলে যা কিছু আপডেট করবেন, তা এই পিসি অ্যাপে অটোমেটিক আপডেট হয়ে যাবে!",
                    "Installation Complete",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                this.Close();
            } catch (Exception ex) {
                btnInstall.Enabled = true;
                MessageBox.Show("Installation Error: " + ex.Message, "Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm());
        }
    }
}
`;
}

function toBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf-8').toString('base64');
  }
  return btoa(unescape(encodeURIComponent(str)));
}

export function buildWindowsExeBatchScript(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const appCs = buildCSharpDesktopAppSource(targetAppUrl);
  const setupCs = buildCSharpSetupInstallerSource(targetAppUrl);
  const appB64 = toBase64Utf8(appCs);
  const setupB64 = toBase64Utf8(setupCs);

  const lines = [
    '@echo off',
    'setlocal EnableDelayedExpansion',
    'title SS SMART META PRO - Windows .EXE Installer Builder (Auto-Update Enabled)',
    'color 0B',
    'cd /d "%~dp0"',
    '',
    'echo ============================================================================',
    'echo    SS SMART META PRO - WINDOWS DESKTOP .EXE INSTALLER GENERATOR',
    'echo    Developed by MD. SHAMIM REZA  ^|  Auto-Update Cloud Sync Enabled',
    'echo ============================================================================',
    'echo.',
    'echo [1/4] Locating built-in Windows .NET C# Compiler (csc.exe)...',
    '',
    'set "CSC_PATH="',
    'if exist "%WINDIR%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe" (',
    '    set "CSC_PATH=%WINDIR%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe"',
    ') else if exist "%WINDIR%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe" (',
    '    set "CSC_PATH=%WINDIR%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"',
    ')',
    '',
    'if "%CSC_PATH%"=="" (',
    '    echo [ERROR] Microsoft .NET Framework v4.0 compiler was not found on this PC.',
    '    pause',
    '    exit /b 1',
    ')',
    'echo       Found compiler: %CSC_PATH%',
    '',
    'set "CORE_DIR=%~dp0installer_core"',
    'if not exist "%CORE_DIR%" mkdir "%CORE_DIR%"',
    '',
    'if not exist "%CORE_DIR%\\SSSmartMetaApp.cs" (',
    '    > "%CORE_DIR%\\app.b64" echo ' + appB64,
    '    certutil -f -decode "%CORE_DIR%\\app.b64" "%CORE_DIR%\\SSSmartMetaApp.cs" >nul 2>&1',
    '    del /q "%CORE_DIR%\\app.b64" >nul 2>&1',
    ')',
    'if not exist "%CORE_DIR%\\SSSmartMetaSetup.cs" (',
    '    > "%CORE_DIR%\\setup.b64" echo ' + setupB64,
    '    certutil -f -decode "%CORE_DIR%\\setup.b64" "%CORE_DIR%\\SSSmartMetaSetup.cs" >nul 2>&1',
    '    del /q "%CORE_DIR%\\setup.b64" >nul 2>&1',
    ')',
    '',
    'echo [2/4] Compiling Standalone Desktop App (SS_Smart_Meta_Pro.exe)...',
    '"%CSC_PATH%" /nologo /target:winexe /out:"%~dp0SS_Smart_Meta_Pro.exe" /r:System.dll /r:System.Windows.Forms.dll "%CORE_DIR%\\SSSmartMetaApp.cs"',
    'if errorlevel 1 (',
    '    echo [ERROR] Failed to compile SS_Smart_Meta_Pro.exe',
    '    pause',
    '    exit /b 1',
    ')',
    '',
    'echo [3/4] Compiling Standalone Windows Setup Installer (SS_Smart_Meta_Setup_Installer.exe)...',
    '"%CSC_PATH%" /nologo /target:winexe /out:"%~dp0SS_Smart_Meta_Setup_Installer.exe" /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll /resource:"%~dp0SS_Smart_Meta_Pro.exe",SSSmartMetaPro.exe "%CORE_DIR%\\SSSmartMetaSetup.cs"',
    'if errorlevel 1 (',
    '    echo [ERROR] Failed to compile SS_Smart_Meta_Setup_Installer.exe',
    '    pause',
    '    exit /b 1',
    ')',
    '',
    'echo.',
    'echo [4/4] SUCCESS! Both Windows .EXE files have been created in this folder:',
    'echo       1. %~dp0SS_Smart_Meta_Setup_Installer.exe  (Full Windows Setup Installer)',
    'echo       2. %~dp0SS_Smart_Meta_Pro.exe              (Portable Auto-Updating Desktop App)',
    'echo.',
    'echo Opening Windows Setup Installer now...',
    'start "" "%~dp0SS_Smart_Meta_Setup_Installer.exe"',
    'exit /b 0'
  ];
  return lines.join('\r\n');
}

export function buildReadmeInstructions(targetAppUrl: string = DEFAULT_PUBLISHED_APP_URL): string {
  const lines = [
    '================================================================================',
    '   SS SMART META PRO - WINDOWS PC .EXE INSTALLER & AUTO-UPDATE SYSTEM',
    '   Developed by MD. SHAMIM REZA (Admin Exclusive)',
    '================================================================================',
    '',
    '১. কিভাবে .BAT থেকে সরাসরি ইন্সটলার .EXE তৈরি হবে:',
    '--------------------------------------------------------------------------------',
    '• এই ফোল্ডারের "BUILD_WINDOWS_EXE_INSTALLER.bat" অথবা "DIRECT_INSTALL_NOW.bat"',
    '  ফাইলটিতে ডাবল-ক্লিক করুন।',
    '• ডাবল-ক্লিক করার ২ সেকেন্ডের মধ্যে এই ফোল্ডারের ভেতরেই ২টি আসল .EXE ফাইল তৈরি হবে:',
    '  (ক) SS_Smart_Meta_Setup_Installer.exe  --> এটি মূল Windows Installer (.exe)',
    '  (খ) SS_Smart_Meta_Pro.exe              --> সরাসরি চালানোর পোর্টেবল অ্যাপ (.exe)',
    '',
    '২. কিভাবে যেকোনো Windows PC-তে ইনস্টল করবেন:',
    '--------------------------------------------------------------------------------',
    '• তৈরি হওয়া "SS_Smart_Meta_Setup_Installer.exe" ফাইলটিতে ডাবল-ক্লিক করলে Windows Setup',
    '  উইন্ডো চালু হবে। সেখানে "INSTALL NOW (.EXE)" বাটনে ক্লিক করলেই পিসির Desktop এবং',
    '  Start Menu-তে "SS SMART META PRO" ইনস্টল হয়ে যাবে।',
    '• আপনি চাইলে শুধুমাত্র এই একটি "SS_Smart_Meta_Setup_Installer.exe" ফাইল যেকোনো অন্য',
    '  কম্পিউটারে বা ক্লায়েন্টের পিসিতে দিয়ে সরাসরি ইনস্টল করতে পারবেন।',
    '',
    '৩. অটো-আপডেট (Auto-Update) কিভাবে কাজ করে:',
    '--------------------------------------------------------------------------------',
    '• ইনস্টল করা পিসি অ্যাপটি (SS_Smart_Meta_Pro.exe) সরাসরি আপনার লাইভ সার্ভার ও',
    '  অ্যাডমিন প্যানেলের সাথে যুক্ত।',
    '• আপনি পরবর্তীতে মূল অ্যাপে বা অ্যাডমিন প্যানেলে যা কিছু আপডেট বা পরিবর্তন করবেন,',
    '  পিসিতে ইনস্টল থাকা অ্যাপে সেটি ১০০% অটোমেটিক আপডেট হয়ে যাবে—নতুন করে .EXE',
    '  ইনস্টল করার প্রয়োজন হবে না!',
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

  const batContent = buildWindowsExeBatchScript(appUrl);
  const readmeContent = buildReadmeInstructions(appUrl);
  const appCs = buildCSharpDesktopAppSource(appUrl);
  const setupCs = buildCSharpSetupInstallerSource(appUrl);

  zip.file('BUILD_WINDOWS_EXE_INSTALLER.bat', batContent);
  zip.file('DIRECT_INSTALL_NOW.bat', batContent);
  zip.file('README_BANGLA_INSTRUCTIONS.txt', readmeContent);
  zip.file('installer_core/SSSmartMetaApp.cs', appCs);
  zip.file('installer_core/SSSmartMetaSetup.cs', setupCs);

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
