// TSX uses process.geteuid() when available and otherwise calls os.userInfo().
// Some locked-down Windows service accounts make os.userInfo() fail before tests load.
// Supplying the Unix-compatible accessor avoids that host-only failure.
if (process.platform === "win32" && typeof process.geteuid !== "function") {
  process.geteuid = () => 0;
}
