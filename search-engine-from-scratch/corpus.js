/*
 * Bundled corpus for Search Engine From Scratch.
 *
 * Honest labelling: 80 short documents generated deterministically in code
 * from 20 hand-written topic entries (4 angles per topic: overview,
 * implementation notes, complexity and trade-offs, applied perspective).
 * The text is real explanatory prose written for this project; it is not
 * scraped from the web and no document claims external provenance.
 * UMD: browser (window.SearchCorpus) + Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SearchCorpus = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TOPICS = [
    {
      slug: 'inverted-index', title: 'Inverted Index', category: 'Search Systems',
      tags: ['inverted index', 'posting lists', 'search engine'],
      related: 'BM25 ranking, term frequency, document frequency, posting lists and query processing',
      core: 'An inverted index maps each term in a corpus to a posting list of the documents that contain it, usually with the term frequency in each document. It inverts the natural document-to-terms relationship so a query only touches documents that mention its terms instead of scanning the whole collection.',
      detail: 'Building the index means tokenizing every document, counting term frequencies, and appending entries to posting lists. At query time the engine intersects or unions the posting lists of the query terms, scores the candidate documents with a ranking function such as BM25, and returns the best matches.',
      example: 'A search engine over product documentation stores, for the term "timeout", the list of pages mentioning timeouts together with how often each page mentions it, so the query "timeout retry" only scores pages in the union of the two posting lists.',
      complexity: 'Index construction is linear in the total number of tokens. A query costs time proportional to the total length of the posting lists it reads, which is far smaller than the corpus for selective terms. Memory grows with the number of distinct term-document pairs.',
      application: 'Inverted indexes power web search, log search, code search and documentation search. Production systems compress posting lists, shard them across machines, and update them incrementally as documents arrive.'
    },
    {
      slug: 'bm25-ranking', title: 'BM25 Ranking', category: 'Search Systems',
      tags: ['bm25', 'ranking', 'relevance', 'term frequency'],
      related: 'inverted index posting lists, inverse document frequency, document length normalisation and relevance ranking',
      core: 'BM25 is a probabilistic ranking function that scores a document against a query using term frequency, inverse document frequency, and document length normalisation. Rare query terms contribute more than common ones, and repeated occurrences of a term give diminishing returns through a saturation curve controlled by the parameter k1.',
      detail: 'The length normalisation parameter b penalises long documents that contain a term only because they contain many words. BM25 remains the default lexical ranking function in engines such as Elasticsearch and Lucene because it is fast, robust, and needs no training data.',
      example: 'For the query "database timeout", a short runbook mentioning timeout five times usually outranks a long manual mentioning it once, because term frequency saturation and length normalisation reward focused documents.',
      complexity: 'Scoring one document costs time proportional to the number of query terms, using term frequencies read from the inverted index posting lists. The expensive part of search is candidate generation, not the BM25 arithmetic itself.',
      application: 'BM25 is the lexical half of most hybrid search stacks: it handles exact terms, identifiers and rare words well, while vector retrieval adds semantic matching. Tuning k1 and b on labelled queries is a standard relevance engineering task.'
    },
    {
      slug: 'trie-autocomplete', title: 'Trie and Autocomplete', category: 'Data Structures',
      tags: ['trie', 'prefix tree', 'autocomplete'],
      related: 'prefix search, spelling correction, edit distance, dictionary lookup and search suggestions',
      core: 'A trie, or prefix tree, stores strings character by character so that all words sharing a prefix share the path for that prefix. Looking up a prefix walks down the tree, and every word in the subtree below that node is a completion, which makes tries the classic data structure behind autocomplete and search suggestions.',
      detail: 'Each node holds a map of child characters and a flag marking the end of a word, often with a frequency so suggestions can be ranked by popularity. Tries also support spell checking, IP routing tables, and dictionary operations such as finding the longest prefix match.',
      example: 'When a user types "auto" into a search box, the engine walks to the node for "auto" in the vocabulary trie and lists completions such as "autocomplete" and "automation", ranked by how often each term appears in the corpus.',
      complexity: 'Insert and lookup cost time proportional to the length of the word, independent of how many words are stored. Memory is proportional to the total number of distinct prefixes, which can be large but is shared across similar words.',
      application: 'Autocomplete in search boxes, command palettes, and code editors is commonly trie-backed, sometimes with a compressed radix tree. Pairing a trie with edit-distance spelling correction gives forgiving, fast search suggestions.'
    },
    {
      slug: 'edit-distance', title: 'Edit Distance and Spelling Correction', category: 'Algorithms',
      tags: ['edit distance', 'levenshtein', 'spelling correction', 'did you mean'],
      related: 'trie prefix search, autocomplete suggestions, dynamic programming and fuzzy matching',
      core: 'Levenshtein edit distance counts the minimum insertions, deletions, and substitutions needed to turn one string into another. Search engines use it for spelling correction: when a query term is missing from the vocabulary, the closest known term within a small edit distance becomes the "did you mean" suggestion.',
      detail: 'The classic algorithm fills a dynamic programming table where each cell combines the costs of deleting, inserting, or substituting a character. Practical correctors first filter candidates by length, since edit distance is at least the length difference, and prefer frequent terms when distances tie.',
      example: 'A user who mistypes "algorithm" by dropping one letter still gets results for "algorithm", because the edit distance is one insertion and "algorithm" is a frequent term in the index vocabulary.',
      complexity: 'Computing the distance between strings of length m and n takes O(mn) time and can be done in O(n) space with two rows. Scanning a whole vocabulary is the expensive part, so systems index candidates with tries or deletion neighbourhoods.',
      application: 'Spelling correction improves search boxes, command-line tools, and data cleaning pipelines. The same distance idea appears in DNA sequence alignment and fuzzy record matching.'
    },
    {
      slug: 'heap-priority-queue', title: 'Heap and Priority Queue', category: 'Data Structures',
      tags: ['heap', 'priority queue', 'top k'],
      related: 'top-k retrieval, Dijkstra shortest path, scheduling and heap sort',
      core: 'A binary heap is a complete binary tree stored in an array where every parent is smaller (min-heap) or larger (max-heap) than its children. It implements a priority queue: insert and extract-min both run in logarithmic time, and the minimum element is always at the root.',
      detail: 'A size-k min-heap is the standard way to keep the top k results from a large candidate set: push each candidate, evict the smallest whenever the heap exceeds k, and the survivors are the best k. Search engines use exactly this to select top results without sorting every match.',
      example: 'Ranking ten thousand matching documents down to the best ten results uses a min-heap of size ten, so each candidate costs at most log 10 comparisons instead of a full sort.',
      complexity: 'Heap push and pop are O(log n); building a heap from an array is O(n). Top-k selection over n candidates with a size-k heap is O(n log k) time and O(k) extra space.',
      application: 'Priority queues drive Dijkstra shortest path search, task schedulers, event simulation, and top-k retrieval in search and recommendation systems.'
    },
    {
      slug: 'hash-table', title: 'Hash Table', category: 'Data Structures',
      tags: ['hash table', 'hash map', 'collision'],
      related: 'dictionary lookup, caching, indexing and average constant time access',
      core: 'A hash table stores key-value pairs in an array of buckets chosen by a hash function of the key. With a good hash function and a reasonable load factor, lookup, insertion, and deletion are average-case constant time, which makes hash tables the default dictionary structure in most languages.',
      detail: 'Collisions, where two keys land in the same bucket, are resolved by chaining linked lists or by open addressing with probing. Tables resize and rehash when the load factor grows too high, trading a occasional O(n) rebuild for fast everyday operations.',
      example: 'A search engine keeps its term dictionary in a hash table mapping each term to its posting list, so finding the posting list for a query term is a single hash lookup.',
      complexity: 'Average operations are O(1); worst case degrades to O(n) under adversarial collisions, which is why production hash functions randomise their seed. Memory overhead depends on the load factor.',
      application: 'Hash tables underpin caches, symbol tables in compilers, database hash joins, deduplication, and the vocabulary maps inside inverted indexes.'
    },
    {
      slug: 'binary-search', title: 'Binary Search', category: 'Algorithms',
      tags: ['binary search', 'sorted array', 'logarithmic'],
      related: 'sorted arrays, search boundaries, two pointers and divide and conquer',
      core: 'Binary search finds a target in a sorted array by repeatedly halving the search interval: compare the target with the middle element, then discard the half that cannot contain it. Each step removes half the candidates, giving logarithmic time.',
      detail: 'The same halving idea finds insertion points, first and last occurrences, and answers to monotonic predicate questions such as the minimum capacity that ships packages within a deadline. Most bugs come from interval boundary choices, so stating the invariant clearly matters.',
      example: 'Looking up a word in a sorted dictionary of a million entries takes at most twenty comparisons with binary search, versus a million with a linear scan.',
      complexity: 'Binary search runs in O(log n) time and O(1) extra space iteratively. It requires sorted data or a monotonic predicate; maintaining sorted order is the real cost in dynamic settings.',
      application: 'Binary search appears in database index lookups, version bisection for finding regressions, rate limiting, and capacity planning problems with monotonic feasibility checks.'
    },
    {
      slug: 'sorting-algorithms', title: 'Sorting Algorithms', category: 'Algorithms',
      tags: ['sorting', 'quicksort', 'merge sort', 'heap sort'],
      related: 'heap priority queue, divide and conquer, ranking results and order statistics',
      core: 'Comparison sorting algorithms such as merge sort, quicksort, and heap sort order n elements in O(n log n) comparisons, which is optimal for comparison-based sorting. They differ in constant factors, memory use, stability, and worst-case guarantees.',
      detail: 'Merge sort is stable and predictable but needs extra memory. Quicksort is fast in practice with good pivot choices but degrades on adversarial input. Heap sort works in place using a binary heap. Production standard libraries combine these ideas into hybrid sorts.',
      example: 'Ranking search results by score can use a full sort when the candidate set is small, but a size-k heap is cheaper when only the top few results are displayed.',
      complexity: 'The comparison lower bound is Omega(n log n). Counting sort and radix sort beat it by exploiting key structure, running in linear time for bounded integer keys.',
      application: 'Sorting underlies database query execution, leaderboard generation, interval scheduling, and any pipeline that needs ordered output for merging or deduplication.'
    },
    {
      slug: 'graph-traversal', title: 'Graph Traversal: BFS and DFS', category: 'Algorithms',
      tags: ['graph', 'breadth first search', 'depth first search', 'traversal'],
      related: 'shortest path, Dijkstra, connectivity, topological sort and web crawling',
      core: 'Breadth-first search explores a graph level by level using a queue, while depth-first search dives along one path using a stack or recursion. Both visit every reachable vertex and edge once when adjacency lists are used, and both need a visited set to avoid cycles.',
      detail: 'BFS finds shortest paths in unweighted graphs because it reaches vertices in order of distance. DFS suits connectivity, cycle detection, topological ordering, and backtracking search. Choosing between them depends on whether distance order or path structure matters.',
      example: 'A web crawler uses BFS from a seed page to discover nearby pages first, while a build system uses DFS over the dependency graph to order compilation tasks.',
      complexity: 'Both traversals run in O(V + E) time with adjacency lists. BFS memory can grow with the frontier width; DFS memory grows with path depth.',
      application: 'Graph traversal powers social network analysis, recommendation candidate generation, maze solving, dependency resolution, and reachability checks in compilers and networks.'
    },
    {
      slug: 'dijkstra-shortest-path', title: 'Dijkstra Shortest Path', category: 'Algorithms',
      tags: ['dijkstra', 'shortest path', 'priority queue', 'graph'],
      related: 'graph traversal breadth first search, heap priority queue and weighted graphs',
      core: 'Dijkstra algorithm finds shortest paths from a source vertex in a graph with non-negative edge weights. It repeatedly extracts the unsettled vertex with the smallest tentative distance from a priority queue and relaxes its outgoing edges.',
      detail: 'The greedy choice is safe because any alternative path to that vertex would have to leave the settled region through an edge of non-negative weight, so it cannot be shorter. Negative weights break the argument and need Bellman-Ford instead.',
      example: 'A maps service models intersections as vertices and road segments as weighted edges, then runs Dijkstra with a binary heap to route between two locations.',
      complexity: 'With a binary heap, Dijkstra runs in O((V + E) log V). A Fibonacci heap improves the theoretical bound, but binary heaps are faster in practice for most graph sizes.',
      application: 'Shortest path algorithms drive routing, network protocols such as OSPF, logistics planning, and pathfinding in games, often with A-star heuristics layered on top.'
    },
    {
      slug: 'dynamic-programming', title: 'Dynamic Programming', category: 'Algorithms',
      tags: ['dynamic programming', 'memoization', 'optimal substructure'],
      related: 'edit distance, recursion, overlapping subproblems and sequence alignment',
      core: 'Dynamic programming solves problems with overlapping subproblems and optimal substructure by computing each subproblem once and reusing the answer. Memoised recursion and bottom-up tables are two views of the same idea.',
      detail: 'Classic examples include edit distance, knapsack, longest common subsequence, and shortest paths in DAGs. The craft is defining the state precisely: what the subproblem means, how answers combine, and which base cases anchor the recurrence.',
      example: 'Computing Levenshtein edit distance for spelling correction fills a table of prefix-to-prefix distances, reusing smaller answers instead of recomputing them exponentially many times.',
      complexity: 'Time is proportional to the number of states times the cost per transition. Space can often be reduced when transitions only depend on the previous row or a few recent states.',
      application: 'Dynamic programming appears in sequence alignment, resource allocation, text diffing, parsing, and reinforcement learning value iteration.'
    },
    {
      slug: 'b-tree-index', title: 'B-Tree Database Index', category: 'Databases',
      tags: ['b-tree', 'database index', 'storage'],
      related: 'hash table lookup, sorted storage, range queries and disk pages',
      core: 'A B-tree is a balanced search tree with high fan-out designed for disk storage: each node holds many keys and fits in a page, so a lookup touches only a few pages even for billions of rows. Databases use B-trees as their default index structure.',
      detail: 'Unlike a hash table, a B-tree keeps keys sorted, so it supports range queries, prefix scans, and ordered output in addition to point lookups. Insertions split full nodes and deletions merge sparse ones, keeping the tree balanced.',
      example: 'An index on a users table email column lets the database find one account by email in a handful of page reads instead of scanning the whole table.',
      complexity: 'Search, insert, and delete are O(log n) with a large logarithm base equal to the node fan-out, so real trees are shallow. Write amplification and page splits are the practical costs.',
      application: 'B-trees index relational databases, filesystems, and key-value stores. Log-structured merge trees are the main alternative when write throughput matters more than read latency.'
    },
    {
      slug: 'transformer-architecture', title: 'Transformer Architecture', category: 'Machine Learning',
      tags: ['transformer', 'attention', 'language model'],
      related: 'self attention, tokenization, embeddings, large language models and neural networks',
      core: 'The transformer is a neural network architecture built around self-attention, which lets every token in a sequence weigh information from every other token. Stacked attention and feed-forward layers, with residual connections and layer normalisation, form the backbone of modern large language models.',
      detail: 'Unlike recurrent networks, transformers process sequences in parallel during training, which scales well on GPUs. Positional information is added through positional encodings or rotary embeddings because attention itself is order-agnostic.',
      example: 'A language model reads a prompt as tokens, passes them through dozens of transformer layers, and predicts the next token from the final representation of the last position.',
      complexity: 'Self-attention cost grows quadratically with sequence length in both compute and memory, which motivates FlashAttention, sliding-window attention, and other long-context optimisations.',
      application: 'Transformers power large language models, machine translation, speech recognition, vision models, and protein structure prediction.'
    },
    {
      slug: 'attention-mechanism', title: 'Attention Mechanism', category: 'Machine Learning',
      tags: ['attention', 'queries keys values', 'transformer'],
      related: 'transformer architecture, embeddings, tokenization and neural networks',
      core: 'Attention computes, for each query vector, a weighted average of value vectors where the weights come from matching the query against key vectors. Scaled dot-product attention divides by the square root of the key dimension to keep softmax gradients healthy.',
      detail: 'Multi-head attention runs several attention operations in parallel with different learned projections, letting the model track different relationships at once: syntax in one head, coreference in another, position in a third.',
      example: 'In the sentence "the animal did not cross the street because it was tired", attention lets the representation of "it" draw strongly on "animal" rather than "street".',
      complexity: 'Attention over a sequence of length n with dimension d costs O(n squared d) compute. KV caching avoids recomputing keys and values during autoregressive generation.',
      application: 'Attention is the core of transformers for language, vision, and multimodal models, and also appears in recommendation and retrieval reranking systems.'
    },
    {
      slug: 'word-embeddings', title: 'Word and Text Embeddings', category: 'Machine Learning',
      tags: ['embeddings', 'vector similarity', 'semantic search'],
      related: 'TF-IDF vector similarity, cosine similarity, retrieval augmented generation and semantic search',
      core: 'Embeddings map words, sentences, or documents to dense vectors so that semantic similarity becomes geometric closeness, usually measured by cosine similarity. Neural embedding models learn these vectors from large corpora so paraphrases land near each other even without shared words.',
      detail: 'Classical sparse vectors such as TF-IDF also support cosine similarity, but they only match exact terms. Dense neural embeddings generalise across vocabulary, at the cost of needing a trained model and approximate nearest neighbour indexes for scale.',
      example: 'A semantic search for "how do I reset my password" can retrieve a help article titled "account recovery steps" because their embedding vectors are close, even though few words overlap.',
      complexity: 'Exact nearest neighbour search over N vectors of dimension d costs O(Nd); approximate indexes such as HNSW trade a little recall for large speedups.',
      application: 'Embeddings power semantic search, recommendation, clustering, deduplication, and the retrieval step of retrieval augmented generation systems.'
    },
    {
      slug: 'retrieval-augmented-generation', title: 'Retrieval Augmented Generation', category: 'Machine Learning',
      tags: ['rag', 'retrieval augmented generation', 'llm'],
      related: 'embeddings vector similarity, BM25 ranking, inverted index and large language models',
      core: 'Retrieval augmented generation grounds a language model in external documents: a retriever first finds relevant passages, then the model generates an answer conditioned on those passages. This reduces hallucination and lets answers cite sources the model never saw in training.',
      detail: 'Production RAG pipelines chunk documents, index them with BM25 and dense embeddings, fuse the rankings, rerank candidates, and pack the best passages into the prompt. Evaluation measures both retrieval quality and answer faithfulness.',
      example: 'A support assistant retrieves the current refund policy pages for a customer question and answers from those pages, so policy updates take effect without retraining the model.',
      complexity: 'Latency is dominated by retrieval plus generation; cost scales with prompt length. Chunk size and top-k choices trade recall against context noise and token spend.',
      application: 'RAG is the standard architecture for enterprise chatbots over private documents, code assistants over repositories, and search products that answer with citations.'
    },
    {
      slug: 'tokenization', title: 'Tokenization for Language Models', category: 'Machine Learning',
      tags: ['tokenization', 'byte pair encoding', 'vocabulary'],
      related: 'transformer architecture, embeddings, inverted index terms and language models',
      core: 'Tokenization splits text into units a model can consume: words, subwords, characters, or bytes. Byte pair encoding learns a vocabulary of frequent subword merges, balancing vocabulary size against sequence length for language models.',
      detail: 'Search engines tokenize too, usually into normalised words with stopword removal and stemming. The choice of tokenizer affects everything downstream: index size, model context usage, and how rare words or code identifiers are handled.',
      example: 'The word "unbelievable" might tokenize into "un", "believ", and "able" for a language model, while a search index would store the whole normalised word as one term.',
      complexity: 'Tokenization is linear in input length with a trained merge table. Vocabulary size trades embedding parameters against average sequence length.',
      application: 'Tokenizers sit at the front of every language model and search pipeline; mismatched tokenization between indexing and querying is a classic source of silent relevance bugs.'
    },
    {
      slug: 'gradient-descent', title: 'Gradient Descent and Optimisation', category: 'Machine Learning',
      tags: ['gradient descent', 'optimisation', 'learning rate'],
      related: 'neural networks, backpropagation, overfitting and loss functions',
      core: 'Gradient descent minimises a loss function by repeatedly stepping parameters opposite to the gradient of the loss. The learning rate controls step size: too small trains slowly, too large diverges or oscillates around the minimum.',
      detail: 'Stochastic gradient descent estimates the gradient from a mini-batch of examples, adding noise that can help escape sharp minima. Adam adapts per-parameter learning rates using running averages of gradients and their squares, and is the default optimiser for deep learning.',
      example: 'Training a neural network computes gradients by backpropagation on each mini-batch, then Adam updates millions of weights a small step at a time for thousands of iterations.',
      complexity: 'Each step costs one forward and backward pass over the mini-batch. Convergence speed depends on loss curvature, conditioning, and learning-rate schedule such as warmup and cosine decay.',
      application: 'Gradient-based optimisation trains neural networks, logistic regression, recommender systems, and differentiable simulation or rendering pipelines.'
    },
    {
      slug: 'overfitting-regularisation', title: 'Overfitting and Regularisation', category: 'Machine Learning',
      tags: ['overfitting', 'regularisation', 'generalisation', 'validation'],
      related: 'gradient descent, neural networks, evaluation metrics and train test split',
      core: 'Overfitting happens when a model memorises training data, including its noise, and performs worse on unseen examples. The gap between training error and validation error is the standard diagnostic.',
      detail: 'Regularisation fights overfitting through weight decay, dropout, early stopping, data augmentation, and simpler models. Honest evaluation needs a held-out test set that never influences training or tuning decisions.',
      example: 'A classifier that scores 99 percent on training data but 82 percent on validation data is overfitting; adding dropout and weight decay usually narrows the gap.',
      complexity: 'Regularisation adds little compute but many hyperparameters. Cross-validation multiplies training cost by the number of folds in exchange for more reliable estimates.',
      application: 'Managing overfitting is central to machine learning practice, from small tabular models to large language model fine-tuning with limited labelled data.'
    },
    {
      slug: 'neural-networks', title: 'Neural Networks and Backpropagation', category: 'Machine Learning',
      tags: ['neural networks', 'backpropagation', 'deep learning'],
      related: 'gradient descent optimisation, transformer architecture, attention and embeddings',
      core: 'A neural network composes layers of weighted sums and non-linear activations to approximate complex functions. Backpropagation applies the chain rule to compute gradients for every weight efficiently, and gradient descent uses those gradients to reduce the loss.',
      detail: 'Depth lets networks build hierarchical features: edges to shapes to objects in vision, characters to words to meaning in language. Residual connections, normalisation, and careful initialisation make very deep networks trainable.',
      example: 'An image classifier passes pixels through convolutional layers that detect textures and parts, then a final layer outputs class probabilities trained with cross-entropy loss.',
      complexity: 'Training cost scales with parameters times dataset size times epochs; inference is one forward pass. Backpropagation costs roughly twice a forward pass.',
      application: 'Neural networks underpin language models, computer vision, speech recognition, recommendation ranking, and scientific modelling.'
    }
  ];

  var ANGLES = [
    {
      suffix: 'overview', label: '',
      build: function (t) {
        return t.core + ' ' + t.detail +
          ' Related concepts include ' + t.related + '.';
      }
    },
    {
      suffix: 'implementation', label: ': Implementation Notes',
      build: function (t) {
        return 'Implementing ' + t.title.toLowerCase() + ' well starts from the core idea. ' +
          t.core + ' In practice: ' + t.example +
          ' Related concepts include ' + t.related + '.';
      }
    },
    {
      suffix: 'complexity', label: ': Complexity and Trade-offs',
      build: function (t) {
        return t.complexity + ' ' + t.detail +
          ' Related concepts include ' + t.related + '.';
      }
    },
    {
      suffix: 'applied', label: ': Applied Perspective',
      build: function (t) {
        return t.application + ' ' + t.example +
          ' Related concepts include ' + t.related + '.';
      }
    }
  ];

  var documents = [];
  TOPICS.forEach(function (topic) {
    ANGLES.forEach(function (angle) {
      documents.push({
        id: topic.slug + '-' + angle.suffix,
        title: topic.title + angle.label,
        category: topic.category,
        tags: topic.tags,
        body: angle.build(topic)
      });
    });
  });

  function idsFor() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      var slug = arguments[i];
      ANGLES.forEach(function (angle) { out.push(slug + '-' + angle.suffix); });
    }
    return out;
  }

  /*
   * Labelled query set for relevance evaluation. Each query's relevant set
   * is the documents of the two topics a human would judge on-topic for it
   * (8 documents), so precision@5, recall@5 and MRR are meaningful.
   */
  var labelledQueries = [
    { query: 'inverted index posting lists term frequency',
      relevant: idsFor('inverted-index', 'bm25-ranking') },
    { query: 'bm25 ranking relevance document length normalisation',
      relevant: idsFor('bm25-ranking', 'inverted-index') },
    { query: 'trie prefix autocomplete suggestions',
      relevant: idsFor('trie-autocomplete', 'edit-distance') },
    { query: 'spelling correction edit distance did you mean',
      relevant: idsFor('edit-distance', 'trie-autocomplete') },
    { query: 'heap priority queue top k results',
      relevant: idsFor('heap-priority-queue', 'dijkstra-shortest-path') },
    { query: 'hash table collision dictionary lookup',
      relevant: idsFor('hash-table', 'b-tree-index') },
    { query: 'binary search sorted array logarithmic',
      relevant: idsFor('binary-search', 'sorting-algorithms') },
    { query: 'graph traversal breadth first shortest path',
      relevant: idsFor('graph-traversal', 'dijkstra-shortest-path') },
    { query: 'dynamic programming overlapping subproblems memoization',
      relevant: idsFor('dynamic-programming', 'edit-distance') },
    { query: 'transformer self attention language model tokens',
      relevant: idsFor('transformer-architecture', 'attention-mechanism') },
    { query: 'embeddings cosine similarity semantic search retrieval',
      relevant: idsFor('word-embeddings', 'retrieval-augmented-generation') },
    { query: 'gradient descent optimisation learning rate neural network training',
      relevant: idsFor('gradient-descent', 'neural-networks') },
    { query: 'overfitting regularisation validation generalisation',
      relevant: idsFor('overfitting-regularisation', 'gradient-descent') },
    { query: 'tokenization byte pair encoding vocabulary subwords',
      relevant: idsFor('tokenization', 'transformer-architecture') }
  ];

  return {
    documents: documents,
    labelledQueries: labelledQueries,
    topicCount: TOPICS.length,
    description: documents.length + ' documents generated deterministically ' +
      'from ' + TOPICS.length + ' hand-written topic entries (4 angles each).'
  };
});
