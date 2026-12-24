FROM node:24-alpine

# Устанавливаем рабочую директорию
WORKDIR /app

# Копируем package.json и package-lock.json
COPY package*.json ./

# Устанавливаем зависимости
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Копируем все файлы проекта
COPY . .

# Открываем порт
EXPOSE 3030

# Запускаем приложение
CMD ["node", "server.js"]