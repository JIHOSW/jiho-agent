-- 공개 데모에서 Claude API 비용을 막기 위한 하루 대화 횟수 집계
CREATE TABLE chat_usage (
    day   date PRIMARY KEY,
    count int NOT NULL
);
