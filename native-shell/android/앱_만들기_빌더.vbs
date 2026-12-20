Set WshShell = CreateObject("WScript.Shell")
Set Fso = CreateObject("Scripting.FileSystemObject")
ScriptDir = Fso.GetParentFolderName(WScript.ScriptFullName)
PyScript = ScriptDir & "\apk_builder_web.py"
PythonW = "C:\Users\kang\AppData\Local\Programs\Miniconda3\pythonw.exe"
If Not Fso.FileExists(PythonW) Then PythonW = "pythonw.exe"
WshShell.CurrentDirectory = ScriptDir
WshShell.Run """" & PythonW & """ """ & PyScript & """", 0, False
