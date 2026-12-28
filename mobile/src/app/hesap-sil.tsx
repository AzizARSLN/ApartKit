import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { Body, Button, ErrorText, Field, Screen } from "../ui/kit";

export default function DeleteAccount() {
  const { signOut } = useSession();
  const [password, setPassword] = useState("");
  const remove = useMutation({
    mutationFn: () => api("/me/delete-account", { body: { password } }),
    onSuccess: () => signOut(),
  });
  return (
    <Screen>
      <Body>
        Uygulama hesabınız, telefonunuz ve e-postanız giriş bilgilerinden silinir. Dairenizin aidat ve ödeme kayıtları site
        yönetiminde kalır.
      </Body>
      <Body muted>Yeniden kullanmak isterseniz yönetimden yeni kod almanız gerekir.</Body>
      <Field label="Onaylamak için şifreniz" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
      <ErrorText error={remove.error} />
      <Button kind="danger" title="Hesabımı kalıcı olarak sil" disabled={!password} busy={remove.isPending} onPress={() => remove.mutate()} />
    </Screen>
  );
}
