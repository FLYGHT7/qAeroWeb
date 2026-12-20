# Fase 6 · Acceso público e inglés

Pedido de Antonio Locandro, 19 y 20 de diciembre de 2026: ver mapas sin iniciar sesión, inglés por defecto, nombre FLYGHT7 también en el dominio y código en `FLYGHT7/qAeroWeb`.

## Acceso público

- Cada proyecto tiene una casilla **Public**, apagada por defecto. La cambian Admin y quien creó el proyecto, los mismos que pueden borrarlo.
- Sin cuenta se pueden leer la lista de proyectos públicos, cada proyecto y sus capas. Todo lo demás sigue pidiendo sesión.
- Sin cuenta, un proyecto privado responde 401 igual que uno inexistente.
- Al abrir el sitio aparece el mapa con un botón **Sign in**. Si vence la sesión, aparece la pantalla de inicio de sesión.
- Una cuenta con sesión también ve los proyectos públicos, solo para consulta si no tiene otro permiso.

Se descartó un único proyecto público fijo en la configuración, porque obligaría a entrar al servidor para cambiarlo, y los enlaces secretos, porque Antonio pidió que se vea públicamente.

## Inglés por defecto

- El visor abre en inglés para todos. Un botón cambia a español y el navegador recuerda la elección.
- El texto en inglés es la clave y `spanish.ts` guarda la traducción. El tipado falla si falta una. No hace falta una librería para dos idiomas.
- La API traduce sus errores y avisos según `Accept-Language`, que la web envía con el idioma elegido.
- Los nombres de proyectos y capas, los atributos y los avisos son datos y no se traducen.
- Los comandos del servidor y los documentos de trabajo siguen en español.
