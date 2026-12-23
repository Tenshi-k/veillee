' Windows garde l'appli devant : on donne la main au lecteur des que sa fenetre existe.
Set s = CreateObject("WScript.Shell")
s.SendKeys "{F15}" ' touche sans effet : Windows autorise alors le changement de fenetre
For i = 1 To 60
  If s.AppActivate(CLng(WScript.Arguments(0))) Then WScript.Quit 0
  WScript.Sleep 100
Next
