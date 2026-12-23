// Veillee.exe : démarre l'appli sans fenêtre noire, avec ses propres outils. Compilé par outils-paquet.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
[assembly: System.Reflection.AssemblyTitle("Veillée")]
[assembly: System.Reflection.AssemblyProduct("Veillée")]
[assembly: System.Reflection.AssemblyVersion("2.0.0.0")]

static class Lanceur {
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr f);
  [DllImport("user32.dll")] static extern void keybd_event(byte touche, byte scan, uint etat, UIntPtr plus);

  [STAThread] static int Main(string[] args) {
    if (args.Length == 2 && args[0] == "--devant") return Devant(int.Parse(args[1]));
    string ici = AppDomain.CurrentDomain.BaseDirectory, appli = Path.Combine(ici, "appli"), node = Path.Combine(appli, "node.exe");
    if (!File.Exists(node) || !File.Exists(Path.Combine(appli, "src", "serveur.ts"))) {
      Dire("Il manque des fichiers.\n\nSi tu as ouvert Veillée directement dans le fichier .zip, fais d'abord un clic droit dessus, puis « Extraire tout », et relance Veillee.exe depuis le dossier extrait.");
      return 1;
    }
    string donnees = Environment.GetEnvironmentVariable("VEILLEE_DONNEES");
    // Un dossier « donnees » posé à côté de l'exe garde tout au même endroit.
    if (string.IsNullOrEmpty(donnees) && Directory.Exists(Path.Combine(ici, "donnees"))) donnees = Path.Combine(ici, "donnees");
    if (string.IsNullOrEmpty(donnees)) donnees = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Veillee");
    bool premiere = !Directory.Exists(donnees);
    Directory.CreateDirectory(donnees);

    var p = new ProcessStartInfo(node, "src\\serveur.ts --ouvrir") { WorkingDirectory = appli, UseShellExecute = false, CreateNoWindow = true };
    p.EnvironmentVariables["VEILLEE_DONNEES"] = donnees;
    p.EnvironmentVariables["VEILLEE_LANCEUR"] = Application.ExecutablePath;
    Process serveur;
    try { serveur = Process.Start(p); } catch (Exception e) { Dire("Veillée n'a pas pu démarrer.\n\n" + e.Message); return 1; }
    if (premiere && Environment.GetEnvironmentVariable("VEILLEE_SANS_QUESTION") == null) Raccourci(ici);
    if (serveur.WaitForExit(5000) && serveur.ExitCode != 0) {
      Dire("Veillée n'a pas pu démarrer.\n\nLe détail est dans ce fichier :\n" + Path.Combine(donnees, "erreurs.log"));
      return 1;
    }
    return 0;
  }

  static void Dire(string texte) { MessageBox.Show(texte, "Veillée", MessageBoxButtons.OK, MessageBoxIcon.Information); }

  static void Raccourci(string ici) {
    if (MessageBox.Show("Mettre un raccourci Veillée sur le Bureau ?\n\nGarde ensuite le dossier de l'appli à sa place actuelle.", "Veillée", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
    try {
      dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
      dynamic lien = shell.CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Veillee.lnk"));
      lien.TargetPath = Application.ExecutablePath; lien.WorkingDirectory = ici; lien.Save();
    } catch (Exception) { Dire("Je n'ai pas pu créer le raccourci. Tu peux lancer Veillee.exe depuis son dossier."); }
  }

  // Windows garde la fenêtre active devant : on donne la main au lecteur dès que sa fenêtre existe.
  static int Devant(int pid) {
    keybd_event(0x7E, 0, 0, UIntPtr.Zero); keybd_event(0x7E, 0, 2, UIntPtr.Zero); // F15, touche sans effet
    for (int i = 0; i < 60; i++) {
      try {
        var p = Process.GetProcessById(pid);
        if (p.MainWindowHandle != IntPtr.Zero && SetForegroundWindow(p.MainWindowHandle)) return 0;
      } catch (ArgumentException) { return 1; }
      Thread.Sleep(100);
    }
    return 1;
  }
}
