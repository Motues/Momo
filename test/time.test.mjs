import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    formatFullDate,
    formatMonthDay,
    parseDateInput,
    toIsoDateTime,
} from '../src/utils/content/time.ts';

function localParts(date) {
    return {
        year: date.getFullYear(),
        month: date.getMonth(),
        date: date.getDate(),
        hours: date.getHours(),
        minutes: date.getMinutes(),
        seconds: date.getSeconds(),
        milliseconds: date.getMilliseconds(),
    };
}

test('parseDateInput 把无时区日期 / 本地时间按本地时间解析', () => {
    for (const input of ['2024-03-05', '2024/3/5', '2024.03.05']) {
        assert.deepEqual(localParts(parseDateInput(input)), {
            year: 2024,
            month: 2,
            date: 5,
            hours: 0,
            minutes: 0,
            seconds: 0,
            milliseconds: 0,
        }, input);
    }
    assert.deepEqual(localParts(parseDateInput('2024-03-05 14:30')), {
        year: 2024,
        month: 2,
        date: 5,
        hours: 14,
        minutes: 30,
        seconds: 0,
        milliseconds: 0,
    });
    assert.deepEqual(localParts(parseDateInput('2024-03-05T14:30:45')), {
        year: 2024,
        month: 2,
        date: 5,
        hours: 14,
        minutes: 30,
        seconds: 45,
        milliseconds: 0,
    });
    assert.deepEqual(localParts(parseDateInput('2024/3/5 9:05:07')), {
        year: 2024,
        month: 2,
        date: 5,
        hours: 9,
        minutes: 5,
        seconds: 7,
        milliseconds: 0,
    });
});

test('parseDateInput 把带时区 ISO 字符串按 Date 规则解析（Date 入参原样返回）', () => {
    assert.equal(parseDateInput('2024-03-05T14:30:00Z').toISOString(), '2024-03-05T14:30:00.000Z');
    assert.equal(parseDateInput('2024-03-05T14:30:00+08:00').toISOString(), '2024-03-05T06:30:00.000Z');
    assert.equal(parseDateInput('2024-03-05T14:30:00.123Z').toISOString(), '2024-03-05T14:30:00.123Z');

    const original = new Date('2024-01-02T03:04:05Z');
    assert.equal(parseDateInput(original), original);
});

test('parseDateInput / toIsoDateTime 对空值与非法值返回 Invalid Date / 空串', () => {
    for (const input of ['', '   ', 'not a date', '2024-13-99 nope']) {
        assert.ok(Number.isNaN(parseDateInput(input).valueOf()), input);
        assert.equal(toIsoDateTime(input), '', input);
    }
    assert.ok(Number.isNaN(parseDateInput(new Date('invalid')).valueOf()));
    assert.equal(toIsoDateTime(new Date('invalid')), '');
    assert.equal(toIsoDateTime('2024-03-05T14:30:00Z'), '2024-03-05T14:30:00.000Z');
    assert.equal(toIsoDateTime(parseDateInput('2024-03-05')), parseDateInput('2024-03-05').toISOString());
});

test('formatFullDate / formatMonthDay 使用本地日期与对应语言格式', () => {
    const date = parseDateInput('2024-03-05');
    const enFull = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
    assert.equal(formatFullDate('2024-03-05', 'en-US'), enFull);
    assert.match(formatFullDate('2024-03-05', 'en-US'), /2024/);
    assert.match(formatFullDate('2024-03-05', 'en-US'), /5/);
    assert.equal(formatFullDate('2024-03-05', 'zh_CN'), formatFullDate('2024-03-05', 'zh-CN'));
    assert.match(formatFullDate('2024-03-05', 'zh-CN'), /2024/);
    assert.match(formatFullDate('2024-03-05', 'zh-CN'), /月/);
    assert.match(formatFullDate('2024-03-05', 'zh-CN'), /日/);

    const enDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
    assert.equal(formatMonthDay('2024-03-05', 'en-US'), enDay);
    const zhDay = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(date);
    const spaced = zhDay
        .replace(/([\u4e00-\u9fa5])([A-Za-z0-9])/g, '$1 $2')
        .replace(/([A-Za-z0-9])([\u4e00-\u9fa5])/g, '$1 $2');
    assert.equal(formatMonthDay('2024-03-05', 'zh-CN'), spaced);
    assert.match(formatMonthDay('2024-03-05', 'zh-CN'), /月/);
});
