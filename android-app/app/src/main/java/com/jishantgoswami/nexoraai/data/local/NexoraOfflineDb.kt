package com.jishantgoswami.nexoraai.data.local

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.jishantgoswami.nexoraai.data.model.*

/** Small local cache for offline viewing plus notes/tasks. */
class NexoraOfflineDb(context: Context) : SQLiteOpenHelper(context, "nexora_offline.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS cache (kind TEXT NOT NULL, item_key TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(kind,item_key))")
        db.execSQL("CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS local_tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { }

    private fun markSynced() { writableDatabase.execSQL("INSERT OR REPLACE INTO metadata(key,value) VALUES('last_sync',datetime('now'))") }
    fun getLastSyncedAt(): String? = readableDatabase.rawQuery("SELECT value FROM metadata WHERE key='last_sync'", null).use { if (it.moveToFirst()) it.getString(0) else null }
    private fun save(kind:String, rows:List<Pair<String,String>>) {
        writableDatabase.beginTransaction()
        try {
            writableDatabase.delete("cache", "kind=?", arrayOf(kind))
            rows.forEach { (key,value) -> val cv=ContentValues().apply { put("kind",kind); put("item_key",key); put("payload",value) }; writableDatabase.insertWithOnConflict("cache",null,cv,SQLiteDatabase.CONFLICT_REPLACE) }
            markSynced(); writableDatabase.setTransactionSuccessful()
        } finally { writableDatabase.endTransaction() }
    }
    private fun load(kind:String):List<String> = readableDatabase.rawQuery("SELECT payload FROM cache WHERE kind=? ORDER BY item_key", arrayOf(kind)).use { c -> buildList { while(c.moveToNext()) add(c.getString(0)) } }
    // The cache is deliberately conservative: if data cannot be decoded, return an empty list rather than crash.
    fun saveAssistants(items:List<Assistant>) = save("assistants", items.map { it.id to org.json.JSONObject().put("id",it.id).put("name",it.name).toString() })
    fun loadAssistants():List<Assistant> = load("assistants").mapNotNull { runCatching { val o=org.json.JSONObject(it); Assistant(id=o.optString("id"),name=o.optString("name")) }.getOrNull() }
    fun saveTeams(items:List<Team>) = save("teams", items.map { it.id to org.json.JSONObject().put("id",it.id).put("name",it.name).toString() })
    fun loadTeams():List<Team> = load("teams").mapNotNull { runCatching { val o=org.json.JSONObject(it); Team(id=o.optString("id"),name=o.optString("name")) }.getOrNull() }
    fun saveConversations(items:List<Conversation>) = save("conversations", items.map { it.id to org.json.JSONObject().put("id",it.id).put("title",it.title).put("mode",it.mode).toString() })
    fun loadConversations():List<Conversation> = load("conversations").mapNotNull { runCatching { val o=org.json.JSONObject(it); Conversation(id=o.optString("id"),title=o.optString("title"),mode=o.optString("mode")) }.getOrNull() }
    fun saveMessages(conversationId:String, items:List<ChatMessage>) = save("messages:$conversationId", items.map { it.id to org.json.JSONObject().put("id",it.id).put("conversationId",it.conversationId).put("content",it.content).put("senderType",it.senderType).toString() })
    fun loadMessages(conversationId:String):List<ChatMessage> = load("messages:$conversationId").mapNotNull { runCatching { val o=org.json.JSONObject(it); ChatMessage(id=o.optString("id"),conversationId=o.optString("conversationId"),content=o.optString("content"),senderType=o.optString("senderType")) }.getOrNull() }
    fun saveFiles(items:List<ProjectFile>) = save("files", items.map { it.id to org.json.JSONObject().put("id",it.id).put("path",it.path).put("name",it.name).put("content",it.content).toString() })
    fun loadFiles():List<ProjectFile> = load("files").mapNotNull { runCatching { val o=org.json.JSONObject(it); ProjectFile(id=o.optString("id"),path=o.optString("path"),name=o.optString("name"),content=o.optString("content")) }.getOrNull() }
    fun saveSupportTasks(items:List<SupportCodingTask>) = save("support", items.map { it.id to org.json.JSONObject().put("id",it.id).put("instruction",it.instruction).put("status",it.status).toString() })
    fun loadSupportTasks():List<SupportCodingTask> = load("support").mapNotNull { runCatching { val o=org.json.JSONObject(it); SupportCodingTask(id=o.optString("id"),instruction=o.optString("instruction"),status=o.optString("status")) }.getOrNull() }
    fun saveTasks(items:List<StudioTask>) = save("tasks", items.map { it.id to org.json.JSONObject().put("id",it.id).put("title",it.title).put("description",it.description).put("status",it.status).toString() })
    fun loadTasks():List<StudioTask> = load("tasks").mapNotNull { runCatching { val o=org.json.JSONObject(it); StudioTask(id=o.optString("id"),title=o.optString("title"),description=o.optString("description"),status=o.optString("status")) }.getOrNull() }
    fun saveMemory(items:List<MemoryEntry>) = save("memory", items.map { it.id to org.json.JSONObject().put("id",it.id).put("title",it.title).put("content",it.content).toString() })
    fun loadMemory():List<MemoryEntry> = load("memory").mapNotNull { runCatching { val o=org.json.JSONObject(it); MemoryEntry(id=o.optString("id"),title=o.optString("title"),content=o.optString("content")) }.getOrNull() }

    fun listOfflineNotes():List<OfflineNote> = readableDatabase.rawQuery("SELECT id,title,content,created_at FROM notes ORDER BY created_at DESC",null).use { c -> buildList { while(c.moveToNext()) add(OfflineNote(c.getString(0),c.getString(1),c.getString(2),c.getString(3))) } }
    fun addOfflineNote(title:String,content:String):List<OfflineNote> { val id=java.util.UUID.randomUUID().toString(); val now=java.time.Instant.now().toString(); val v=ContentValues().apply { put("id",id);put("title",title);put("content",content);put("created_at",now) }; writableDatabase.insert("notes",null,v); return listOfflineNotes() }
    fun deleteOfflineNote(id:String):List<OfflineNote> { writableDatabase.delete("notes","id=?",arrayOf(id)); return listOfflineNotes() }
    fun listOfflineTasks():List<OfflineLocalTask> = readableDatabase.rawQuery("SELECT id,title,completed,created_at FROM local_tasks ORDER BY created_at DESC",null).use { c -> buildList { while(c.moveToNext()) add(OfflineLocalTask(c.getString(0),c.getString(1),c.getInt(2)!=0,c.getString(3))) } }
    fun addOfflineTask(title:String):List<OfflineLocalTask> { val id=java.util.UUID.randomUUID().toString(); val now=java.time.Instant.now().toString(); val v=ContentValues().apply { put("id",id);put("title",title);put("completed",0);put("created_at",now) }; writableDatabase.insert("local_tasks",null,v); return listOfflineTasks() }
    fun toggleOfflineTask(id:String):List<OfflineLocalTask> { writableDatabase.execSQL("UPDATE local_tasks SET completed=1-completed WHERE id=?",arrayOf(id)); return listOfflineTasks() }
    fun deleteOfflineTask(id:String):List<OfflineLocalTask> { writableDatabase.delete("local_tasks","id=?",arrayOf(id)); return listOfflineTasks() }
}
